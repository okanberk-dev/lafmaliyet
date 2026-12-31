"use client";

import {
  Archive,
  CalendarDays,
  Check,
  ChevronDown,
  CircleCheck,
  CircleHelp,
  Coffee,
  ListChecks,
  Mic,
  Pencil,
  Plus,
  Store,
  Trash2,
  Upload,
  Wand2,
} from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useMemo, useOptimistic, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { useDil } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { tryAction, useActionTransition } from "@/components/ui/action-error";
import { useCalmMotion } from "@/components/ui/motion";
import { ParaCounter } from "@/components/ui/animated-counter";
import { useHataMetni } from "@/components/magaza/hata-metni";
import { useIsYeri } from "@/components/panel/is-yeri";
import { useParaBicimi } from "@/components/panel/para-kapsami";
import { EASE_OUT, SPRING_SWAP } from "@/components/akmanos/lib/motion-ease";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink, IconButton } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { clearQuery, FilterBar, FilterChip, keepScroll, matches, SearchField, useQueryState, useQueryText, useSettleScroll } from "@/components/ui/filters";
import { Field, Input, NumberInput, Select, Textarea } from "@/components/ui/form";
import { IconTile, toneFor } from "@/components/ui/icon-tile";
import { EmptyState, InfoTip } from "@/components/ui/misc";
import { ActiveFilters, BIG_FIELDS, ChoiceList, FilterButton, SHEET_BTN, type ActiveFilter } from "@/components/ui/mobile-filters";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { Pagination, usePaged } from "@/components/ui/pagination";
import { SortButton, Table, TableWrap, TD, TFootRow, TH, THead, TR } from "@/components/ui/table";
import { BRANCH_REQUIRED } from "@/lib/branches";
import { daysInMonth } from "@/lib/calc/engine";
import { parseNumberTR } from "@/lib/calc/expr";
import { createPosMappingIndex, isSummaryRow } from "@/lib/calc/pos-paste";
import type { MonthField, TillMonth } from "@/lib/calc/types";
import { missingSentence, MONTH_FIELDS, partialSentence, type AsilposListPart } from "@/lib/cash-month";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { num, pct, tl } from "@/lib/format";
import { KESIRSIZ_TUTAR, kesirAsar } from "@/lib/para";
import { genitive } from "@/lib/recipe-change";
import { dayMonthTR } from "@/lib/reminders";
import { cn } from "@/lib/utils";
import {
  applyAsilposMatches,
  applyLineMatches,
  deleteLine,
  matchAsilposName,
  saveLine,
  openSiteProductForSalesLine,
  saveMonthInfo,
  setLegacyMatch,
  setLineMatch,
} from "@/server/actions/sales";
import type { NewFromSiteDraft } from "@/lib/site-menu/new-product";
import type { SiteMenuItem } from "@/lib/site-menu/schema";
import { SiteNewProductDialog } from "../urunler/site/site-new-product";

import { ayBilgisiMetin, ayDurumuEN, listeGunleriEN } from "./ay-bilgisi-metin";
import {
  alanCevir,
  amountProblem,
  cardShareProblem,
  collectSuggestions,
  effectiveValue,
  fieldPayload,
  fieldText,
  fieldValue,
  initialModes,
  inMarginScale,
  kasaHint,
  listVsPos,
  marginColor,
  marginLevelLabel,
  marginScale,
  monthPhase,
  monthSavedToast,
  openDaysHint,
  openDaysProblem,
  suggestProduct,
  discountColumns,
  discountTotals,
  type FieldMode,
  type MappingLite,
  type MarginScale,
} from "./sales-logic";
import { MatchInfoTip } from "./match-info-tip";
import { NewProductDialog } from "./new-product-dialog";
import { ProductPicker, type ProductOption } from "./product-picker";

export type { ProductOption } from "./product-picker";

/** Yazımın seçilebilen şubesi (Satır ekle) */
export interface BranchOption {
  id: string;
  name: string;
}

export interface SalesRow {
  id: number;
  /**
   * AsilPOS'un ay toplamı satırıysa satırın geçtiği gün sayısı (docs/ASILPOS.md › Günlük satış): salt okunur, düzenlenmez ve
   * silinmez, eşleştirmesi POS adıyla (matchAsilposName). ModPOS listesinin satırında null
   */
  asilposDays: number | null;
  posName: string;
  qty: number;
  revenue: number;
  productId: number | null;
  productLabel: string | null;
  isService: boolean;
  matched: boolean;
  /** Bağlı ürünün reçetesi boş: maliyet ortalama oranla tahmini (unitCost null), marj ölçeğine girmez */
  noRecipe: boolean;
  /** "Eski ürün: tahmini maliyetle bırak": ürünü yok, eşleşmeyen sayısına girmez, maliyet tahmini (unitCost null) */
  legacy: boolean;
  /**
   * Mağaza ürünü (PN07; SalesLineCalc.perakende): satırın bütün günleri kasanın mağaza kataloğundan (perakende kimlikli).
   * Panelin ürününe bağlanmaz, eşleşmeyen sayısına girmez, maliyeti tahmini. Yalnız doğruyken yazılır
   */
  perakende?: boolean;
  /**
   * Karışık satırın mağaza ürünü adedi (PN07; breakdowns.ts karisikMagazaAdedi): satır eşleşmeyendir ama bu adet kasanın
   * mağaza kataloğundan gelir, eşleştirilince bağlanmaz ve ayrı "Mağaza ürünü" satırı olur. Yalnız karışık eşleşmeyen satırda
   */
  magazaAdet?: number;
  /**
   * AsilPOS satırı sitenin menü kaleminden geliyorsa kalemin kimliği ve boyu (pos_daily_sales; yalnız ürünsüz satırda, siteye
   * bağlı şubede doldurulur): "Panelde ürün aç (siteden)" bununla açılır. ModPOS satırında ve site kalemi olmayanda null
   */
  siteMenuId: string | null;
  siteSlot: "M" | "L" | null;
  unitCost: number | null;
  net: number;
  cost: number;
  commission: number;
  grossProfit: number;
  margin: number;
  note: string | null;
  avgPrice: number;
  menuPrice: number | null;
  /**
   * AsilPOS satırının indirimden önceki liste değeri (Faz 2; `revenue` indirimden sonradır); bilinmiyorsa ya da ModPOS
   * listesinin satırıysa (liste zaten indirimden önce) null. Tablonun Brüt ve İndirimli sütunları (discountColumns)
   */
  gross: number | null;
  /** AsilPOS satırında içeceğin seçeneğinden ayrılan ek parçası (EXTRA SHOT, SYRUP, ALTERNATIF SÜT) */
  isAddon: boolean;
}

// ---------------------------------------------------------------- Sayaçlar

/**
 * Kayan rakamlı sayaç (components/ui/animated-counter): yazı sayfanın para birimiyle `para.tl()` / `num()` ile aynı
 * (P10a; Türkiye'de "12.500 ₺", Kenya şubesinde "5.260 KES"). Ekran okuyucu ara değerleri değil, son değeri okur; hareket
 * azaltıldığında rakam doğrudan değişir. Sayfanın `SayfaParasi`'si içinde çizilir
 */
export function CountUp({ value, kind = "tl" }: { value: number; kind?: "tl" | "num" }) {
  const para = useParaBicimi();
  return <ParaCounter value={value} birim={para.birim} kind={kind} />;
}

const COVERAGE_SEGMENTS = 20;

/**
 * AkmanOS capacity-allocation çubuğu: cironun ne kadarının bir ürüne ya da HİZMET'e bağlandığı.
 * Dolu parçalar mürekkep, boşlar şerit; açılışta soldan sağa dolar.
 */
export function MatchCoverage({ share }: { share: number }) {
  const reduce = useCalmMotion();
  const clamped = Math.min(1, Math.max(0, share));
  const filled = Math.round(clamped * COVERAGE_SEGMENTS);
  return (
    <div>
      <div className="flex h-6 items-stretch gap-[2px] sm:gap-[3px]" role="img" aria-label={`Eşleştirilmiş ciro ${pct(clamped, 0)}`}>
        {Array.from({ length: COVERAGE_SEGMENTS }, (_, i) => (
          <motion.span
            key={i}
            aria-hidden="true"
            className={cn("min-w-0 flex-1 origin-bottom rounded-[3px]", i < filled ? "bg-ink" : "bg-panel-deep")}
            // initial sunucuda ve istemcide aynı (hidrasyon uyumu); hareket azaltıldığında süre 0
            initial={reduce ? false : { opacity: 0, scaleY: 0.4 }}
            animate={{ opacity: 1, scaleY: 1 }}
            transition={reduce ? { duration: 0 } : { ...SPRING_SWAP, delay: i * 0.012 }}
          />
        ))}
      </div>
      <p className="mt-1.5 flex items-center justify-between gap-2 text-xs text-ink-mute">
        <span>Eşleştirilmiş ciro</span>
        <span className="font-medium text-ink tabular">{pct(clamped, 0)}</span>
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- Ay bilgisi

/** Açık gün alanının "Tüm ay (30)" tek tık düzeltmesi */
function AllMonthButton({ dim, onPick }: { dim: number; onPick: () => void }) {
  const m = ayBilgisiMetin(useDil());
  return (
    <button
      type="button"
      onClick={onPick}
      className="cursor-pointer font-medium text-ink underline decoration-ink/30 underline-offset-2 hover:decoration-ink pointer-coarse:min-h-11"
    >
      {m.tumAy(dim)}
    </button>
  );
}

/** Ay bilgisi alanlarının sırası ve kimlikleri (Genel bakış ve Kasa bağlantıları #m-days, #m-pos) */
const INFO_IDS: Record<MonthField, string> = { posRevenue: "m-pos", openDays: "m-days", discounts: "m-disc", offRevenue: "m-off", cardShare: "m-card" };

/**
 * Ayın bilgileri: POS cirosu, açık gün, indirim, ödenmez ve kartlı satış oranı. Kasa raporu olan ayda boş bırakılan
 * alanlar kasa raporlarından dolar (src/lib/cash-month.ts): alan "Kasadan" rozetiyle salt okunur görünür, dokununca
 * "Elle" kipine geçer; "Kasadakini kullan" geri döndürür. Elle yazılan her zaman geçerlidir. Kaydederken kasa kipindeki
 * ve boş bırakılan alanlar boş (null) gider: değer bir sonraki raporla kendiliğinden değişir. Tutarlar sayfanın para
 * birimiyle (P10a; `SayfaParasi` içinde): Kenya şubesinde etiketler "(KES)", tutarlar kuruşsuz. Dili dil kökünden: mağazanın
 * Satışlar'ında mağaza ekranlarının dili (yazı ve sayı kutuları birlikte), kök olmayan kafede Türkçe. Yalnız kafede çizilen
 * parçalar (Tümü'nün şubesi, kayıtlı ikram, kartlı oran) Türkçedir.
 */
export function MonthInfoForm({
  month,
  label,
  branchId,
  branchName = null,
  info,
  kasa = null,
  settingsCardShare,
  listTotal,
  listPeriod = null,
  asilposList = null,
  currentMonth,
  recordedIkram,
  kartOrani = true,
  className,
}: {
  month: string;
  label: string;
  /**
   * Formun gösterdiği ve yazdığı şube (sunucu doğrular, formBranch): kayıt gönderim anındaki seçime değil buna iner
   * (seçim başka sekmede değişmiş olabilir)
   */
  branchId: string;
  /**
   * "Tümü" birden çok kasanın toplamıyken formun yazdığı şube (Tuzla): başlıkta adıyla, değerler o şubenin. Tek şube
   * seçiliyken ya da tek kasa açıkken null
   */
  branchName?: string | null;
  /** Elle yazılan değerler (kasadan gelenler burada boş) */
  info: Record<MonthField, number | null> & { note: string | null };
  /** Ayın kasa raporlarından değerleri (uygulanmayan null) ve kapsamı; raporu yoksa null */
  kasa?: { values: Record<MonthField, number | null>; till: TillMonth } | null;
  /** Ayarlar › kartlı satış oranı (bu ay için hiçbir oran yoksa geçer) */
  settingsCardShare: number;
  /** Ürün listesinin cirosu (liste ↔ POS kutusu); null: kutu yok ("Tümü"de liste bütün şubelerin) */
  listTotal: number | null;
  /**
   * Süren ayda yüklenen liste kasa raporlarından kısa bir dönemi kapsıyorsa (engine listPeriod) dönemin adı ("1–15
   * Ekim") ve günleri, o günlerin Z toplamı ve indirimi: liste ↔ POS kutusu onlarla karşılaştırır (açık gün ve ciro kasadan geldikçe)
   */
  listPeriod?: { label: string; from: string; through: string; posRevenue: number; discounts: number } | null;
  /**
   * Ayın indiriminin AsilPOS satırlarında zaten düşülmüş kısmı (cash-month.ts asilposListPart): liste ↔ POS kutusu onu
   * listeden bir daha düşmez. Geçiş günü yoksa null
   */
  asilposList?: AsilposListPart | null;
  /** Türkiye saatine göre bu ay; açık gün açıklaması (devam eden ay / kapanmış ay) buna göre */
  currentMonth: string;
  /** Personelin bu ay panele girdiği ikram (Zayi & ikram): ödenmez tutarına öneri, ModPOS'un rakamı esas */
  /** Ayın kayıtlı ikramı (`asilpos`: geçiş gününden itibaren AsilPOS'tan gelen satır sayısı, count'un içinde) */
  recordedIkram?: { count: number; menuValue: number; asilpos?: number };
  /**
   * Kartlı satış oranı alanı (POS komisyonunun payı). Yabancı para birimli şubede false: kart komisyonu orada
   * hesaplanmıyor (KDV'ye bağlı değil, ayrı iş), alanın etkisi olmazdı
   */
  kartOrani?: boolean;
  className?: string;
}) {
  const sayfaParasi = useParaBicimi();
  const dil = useDil();
  const m = ayBilgisiMetin(dil);
  // Örnekler mağazada kafeye özgü sözle yazılmaz (docs/DIL.md › Mağazanın sözü)
  const kafe = useIsYeri() === "kafe";
  const b = ortakBicim(dil);
  const para = dil === "en" ? b.paraBicimi(sayfaParasi.birim) : sayfaParasi;
  const ay = dil === "en" ? b.monthLabel(month) : label;
  const hataMetni = useHataMetni();
  const kasaValues = kasa?.values ?? null;
  const [modes, setModes] = useState<Record<MonthField, FieldMode>>(() => initialModes(info, kasaValues));
  const [texts, setTexts] = useState<Record<MonthField, string>>(() => ({
    openDays: fieldText("openDays", info.openDays, dil),
    posRevenue: fieldText("posRevenue", info.posRevenue, dil),
    discounts: fieldText("discounts", info.discounts, dil),
    offRevenue: fieldText("offRevenue", info.offRevenue, dil),
    cardShare: fieldText("cardShare", info.cardShare, dil),
  }));
  const [note, setNote] = useState(info.note ?? "");
  const [busy, setBusy] = useState(false);
  const inputs = useRef<Partial<Record<MonthField, HTMLInputElement | null>>>({});

  const kasaOf = (f: MonthField) => kasaValues?.[f] ?? null;
  useYazimDili(dil, (yazildigi) =>
    setTexts((t) => Object.fromEntries(MONTH_FIELDS.map((f) => [f, alanCevir(f, t[f], [info[f], kasaOf(f)], yazildigi, dil)])) as Record<MonthField, string>),
  );
  const payloadOf = (f: MonthField) => fieldPayload(f, { mode: modes[f], text: texts[f], kasa: kasaOf(f), manualBefore: info[f] !== null }, dil);
  const payloads = Object.fromEntries(MONTH_FIELDS.map((f) => [f, payloadOf(f)])) as Record<MonthField, number | null>;
  // Kaydedilmemiş değişiklik: gidecek değerler açılıştakinden farklı (dokunulup değiştirilmeyen kasa alanı sayılmaz)
  const snapshot = JSON.stringify([payloads, note.trim()]);
  const [saved, setSaved] = useState(snapshot);
  const dirty = snapshot !== saved;

  /** Alanın geçerli değeri (tutarlılık kutusu, "Bunu yaz"): yazılan ya da kasadaki */
  const effective = (f: MonthField) => effectiveValue(f, { mode: modes[f], text: texts[f], kasa: kasaOf(f), payload: payloads[f] }, dil);
  // Liste kasa raporlarından kısaysa listenin günleriyle (motorun kuralı: açık gün ve ciro kasadan gelirken)
  const byList = listPeriod && modes.posRevenue === "kasa" && modes.openDays === "kasa" ? listPeriod : null;
  const posNum = byList ? byList.posRevenue : effective("posRevenue");
  // Listenin dönemindeki kasa indirimi zaten yalnız ModPOS günlerinin; öteki durumda AsilPOS günlerininki düşülür
  const fromList = byList !== null && modes.discounts === "kasa";
  const list = listTotal ?? 0;
  const { discount: discNum, diff } = listVsPos({
    list,
    discount: (fromList ? byList.discounts : effective("discounts")) ?? 0,
    pos: posNum,
    asilpos: fromList ? null : asilposList,
  });
  const consistent = diff !== null && Math.abs(diff) < 1000;
  const dim = daysInMonth(month);
  const phase = monthPhase(month, currentMonth);
  const elle = (f: MonthField) => modes[f] === "elle";
  const daysError = elle("openDays") ? openDaysProblem(texts.openDays, month, dil) : null;
  const cardError = elle("cardShare") ? cardShareProblem(texts.cardShare) : null;
  /** Boş değil ama okunamayan tutar; ayın gün sayısından büyük açık gün; 0–100 dışında oran */
  const unreadable = (f: MonthField) => elle(f) && texts[f].trim() !== "" && fieldValue(f, texts[f], dil) === null;
  const bad = {
    pos: unreadable("posRevenue"),
    disc: unreadable("discounts"),
    off: unreadable("offRevenue"),
    days: daysError !== null,
    card: cardError !== null,
  };
  const invalid = bad.pos || bad.disc || bad.off || bad.days || bad.card;

  const setText = (f: MonthField, v: string) => setTexts((t) => ({ ...t, [f]: v }));
  /** Kasa kipindeki alana dokunuldu: elle kipine geçer, kasadaki değer dolu ve seçili (yazılan yerine geçer) */
  function takeOver(f: MonthField, typed?: string) {
    setModes((m) => ({ ...m, [f]: "elle" }));
    setText(f, typed ?? fieldText(f, kasaOf(f), dil));
    if (typed === undefined) requestAnimationFrame(() => inputs.current[f]?.select());
  }
  /** "Kasadakini kullan": alan kasa kipine döner */
  const backToKasa = (f: MonthField) => setModes((m) => ({ ...m, [f]: "kasa" }));
  /** Elle bir değer yazar (Tüm ay, Bunu yaz) */
  const write = (f: MonthField, text: string) => {
    setModes((m) => ({ ...m, [f]: "elle" }));
    setText(f, text);
  };

  async function save(e: FormEvent) {
    e.preventDefault();
    if (invalid) return toast.error(daysError ?? cardError ?? m.tutarlariKontrol); // uyari-kodsuz: form
    setBusy(true);
    keepScroll();
    const res = await tryAction(() => saveMonthInfo({ month, ...payloads, note, branchId }));
    setBusy(false);
    // Atılan eylem (E-51): bildirim çıktı, yazılanlar yerinde
    if (!res) return;
    if (res.ok) {
      setSaved(snapshot);
      const msg = monthSavedToast(res.data, ay, dil);
      toast.success(msg.title, { description: msg.description });
    } else toast.error(hataMetni(res.error, dil));
  }

  /** Kipin rozeti (etiket satırının sağında): kasa uygulanan alanda "Kasadan" / "Elle" */
  const chipOf = (f: MonthField) => (kasaOf(f) === null ? null : elle(f) ? <Badge tone="gray">{m.elle}</Badge> : <Badge tone="blue">{m.kasadan}</Badge>);
  /** Alanın altındaki satır: kasanın açıklaması (+ Kasadakini kullan), yoksa alanın kendi açıklaması */
  const hintOf = (f: MonthField, fallback?: ReactNode, extra?: ReactNode): ReactNode => {
    const k = kasaHint(f, kasa, modes[f], texts[f], para, dil);
    if (!k) return extra ? <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">{fallback ? <span>{fallback}</span> : null}{extra}</span> : fallback;
    return (
      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className={elle(f) ? undefined : "text-info"}>{k}</span>
        {elle(f) ? (
          <button type="button" onClick={() => backToKasa(f)} className="cursor-pointer font-medium text-ink underline decoration-ink/30 underline-offset-2 hover:decoration-ink pointer-coarse:min-h-11">
            {m.kasadakiniKullan}
          </button>
        ) : null}
        {extra}
      </span>
    );
  };
  /** Alanın kutusu: kasa kipinde salt okunur ve mavi; dokununca (tıklama, Enter, rakam) elle kipine geçer */
  const input = (f: MonthField, opts: { invalid: boolean; numeric?: boolean; placeholder?: string; filter?: (v: string) => string }) => {
    const kasaMode = !elle(f);
    return (
      <NumberInput
        id={INFO_IDS[f]}
        ref={(el) => {
          inputs.current[f] = el;
        }}
        value={kasaMode ? fieldText(f, kasaOf(f), dil) : texts[f]}
        readOnly={kasaMode}
        onClick={kasaMode ? () => takeOver(f) : undefined}
        onKeyDown={
          kasaMode
            ? (e) => {
                if (e.metaKey || e.ctrlKey || e.altKey) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  takeOver(f);
                } else if (e.key === "Backspace" || e.key === "Delete") {
                  e.preventDefault();
                  takeOver(f, "");
                } else if (/^[\d,.%]$/.test(e.key)) {
                  e.preventDefault();
                  takeOver(f, e.key);
                }
              }
            : undefined
        }
        onChange={kasaMode ? undefined : (e) => setText(f, opts.filter ? opts.filter(e.target.value) : e.target.value)}
        inputMode={opts.numeric ? "numeric" : "decimal"}
        placeholder={opts.placeholder}
        aria-invalid={opts.invalid || undefined}
        aria-description={kasaMode ? m.kasaKutusu : undefined}
        className={cn(opts.invalid ? undefined : "cell-input", kasaMode && "cursor-pointer bg-info-soft text-info ring-info/25")}
      />
    );
  };

  const t = kasa?.till ?? null;
  const strip = !t ? null : t.partialFrom ? (
    { tone: "warn" as const, text: dil === "en" ? ayDurumuEN(t) : partialSentence(t), link: false }
  ) : t.missing.length || t.closed?.length ? (
    { tone: t.missing.length ? ("warn" as const) : ("info" as const), text: dil === "en" ? ayDurumuEN(t) : missingSentence(t), link: true }
  ) : (
    {
      tone: "info" as const,
      // Raporlar başlamadan önceki ModPOS föy günleri eksik sayılmaz; kaç günün föyden sayıldığı burada (docs/arsiv/MODPOS-API.md › Ay rakamına yedek)
      text: m.raporlar(b.num(t.reported), t.modpos?.length ? b.num(t.modpos.length) : null, dil === "en" ? b.uzunTarih(t.lastDate) : dayMonthTR(t.lastDate)),
      link: false,
    }
  );
  const offValue = effective("offRevenue") ?? 0;

  return (
    <Card className={className}>
      <CardHeader
        icon={<CalendarDays />}
        title={branchName ? `${m.baslik(ay)} · ${branchName}` : m.baslik(ay)}
        description={
          branchName
            ? `Tümü seçiliyken form ${genitive(branchName)} ay bilgisini gösterir ve yazar; öteki şube için şube seçiciden şubeyi seçin.`
            : m.aciklama
        }
      />
      <CardContent className="flex flex-1 flex-col">
        {/* Telefonda tek sütun ve 48px alanlar */}
        <form onSubmit={save} className={cn("flex flex-1 flex-col gap-3", BIG_FIELDS)}>
          {strip ? (
            <Notice
              tone={strip.tone === "warn" ? "warn" : "neutral"}
              size="sm"
              live="polite"
              title={strip.text}
              action={strip.link ? <NoticeLink href={`/panel/kasa?ay=${month}`}>{m.kasaRaporunaGit}</NoticeLink> : undefined}
            />
          ) : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field
              label={m.ciro(para.simge)}
              aside={chipOf("posRevenue")}
              tip={m.ciroIpucu}
              htmlFor="m-pos"
              error={bad.pos ? amountProblem(texts.posRevenue, dil) : undefined}
              hint={hintOf("posRevenue")}
            >
              {input("posRevenue", { invalid: bad.pos, placeholder: "0" })}
            </Field>
            <Field
              label={m.acikGun}
              aside={chipOf("openDays")}
              tip={m.acikGunIpucu}
              htmlFor="m-days"
              // Hata çıktığında da "Tüm ay" tek tık düzeltmesi görünür kalır (ör. Eylül'e 31 yazıldı)
              error={
                daysError ? (
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span>{daysError}</span>
                    {phase !== "running" ? <AllMonthButton dim={dim} onPick={() => write("openDays", String(dim))} /> : null}
                  </span>
                ) : undefined
              }
              hint={hintOf(
                "openDays",
                openDaysHint(texts.openDays, month, currentMonth, dil),
                phase !== "running" && (elle("openDays") ? texts.openDays.trim() : fieldText("openDays", kasaOf("openDays"), dil)) !== String(dim) ? (
                  <AllMonthButton dim={dim} onPick={() => write("openDays", String(dim))} />
                ) : null,
              )}
            >
              {input("openDays", {
                invalid: bad.days,
                numeric: true,
                placeholder: phase === "running" ? m.buguneKadar : m.ornek(dim),
                filter: (v) => v.replace(/\D/g, "").slice(0, 2),
              })}
            </Field>
            <Field
              label={m.indirim(para.simge)}
              aside={chipOf("discounts")}
              tip={m.kdvDahil}
              htmlFor="m-disc"
              error={bad.disc ? amountProblem(texts.discounts, dil) : undefined}
              hint={hintOf("discounts")}
            >
              {input("discounts", { invalid: bad.disc })}
            </Field>
            <Field
              label={m.odenmez(para.simge)}
              aside={chipOf("offRevenue")}
              tip={kafe ? m.odenmezIpucu : m.odenmezIpucuMagaza}
              htmlFor="m-off"
              error={bad.off ? amountProblem(texts.offRevenue, dil) : undefined}
              hint={hintOf(
                "offRevenue",
                undefined,
                recordedIkram?.count ? (
                  <span>
                    {recordedIkram.asilpos ? "Kayıtlı ikram (AsilPOS dahil)" : "Panelde kayıtlı ikram"}: {num(recordedIkram.count)} kayıt, menü fiyatıyla {para.tl(recordedIkram.menuValue)}.{" "}
                    {Math.abs(offValue - recordedIkram.menuValue) >= 1 ? (
                      <button
                        type="button"
                        className="cursor-pointer font-medium text-ink-soft underline underline-offset-2 hover:text-ink"
                        onClick={() => write("offRevenue", num(recordedIkram.menuValue, 2))}
                      >
                        Bunu yaz
                      </button>
                    ) : null}
                  </span>
                ) : null,
              )}
            >
              {input("offRevenue", { invalid: bad.off })}
            </Field>
            {kartOrani ? (
              <Field
                label="Kartlı satış oranı (%)"
                aside={chipOf("cardShare")}
                tip="Kredi kartı + yemek kartı ÷ Z toplamı. Satış raporundaki POS komisyonu = ciro × komisyon × bu oran. Gelir-gider'deki banka POS komisyonu yemek kartını saymaz (yemek kartının komisyonu kendi faturasıyla): kasa raporu olan ayda bu orandan kasanın yemek kartı payı düşülür."
                htmlFor="m-card"
                error={cardError ?? undefined}
                hint={hintOf("cardShare", kasaOf("cardShare") === null && !texts.cardShare.trim() ? "Boşsa Ayarlar'daki oran kullanılır" : undefined)}
              >
                {input("cardShare", { invalid: bad.card, placeholder: `Ayarlar: ${num(settingsCardShare * 100, 1)}` })}
              </Field>
            ) : null}
          </div>
          <Field label={m.not} htmlFor="m-note">
            <Textarea id="m-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="max-h-48 min-h-16 [field-sizing:content]" />
          </Field>
          {diff !== null ? (
            <Notice
              tone={consistent ? "good" : "warn"}
              size="sm"
              risk={consistent ? undefined : "para"}
              live="polite"
              className="tabular"
              title={`${consistent ? m.tutarli : m.kontrolEdin}${m.fark({ donem: byList ? (dil === "en" ? listeGunleriEN(byList.from, byList.through) : byList.label) : null, liste: para.tl(list), indirim: para.tl(discNum), net: para.tl(list - discNum), fark: para.tl(diff) })}`}
            />
          ) : null}
          <div className="mt-auto flex flex-wrap items-center justify-end gap-3 pt-1">
            {dirty ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-ink-mute">
                <span className="size-1.5 rounded-full bg-warn" aria-hidden="true" />
                {m.kaydedilmemis}
              </span>
            ) : null}
            <Button type="submit" variant={dirty ? "primary" : "secondary"} disabled={busy} className="max-sm:min-h-12 max-sm:w-full">
              {busy ? m.kaydediliyor : m.kaydet}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- Satış tablosu

type RowStatus = "service" | "matched" | "unmatched" | "legacy" | "perakende";

function rowStatus(r: SalesRow): RowStatus {
  return r.isService ? "service" : r.matched ? "matched" : r.legacy ? "legacy" : r.perakende ? "perakende" : "unmatched";
}

/** Adresteki ?durum= değerleri (bildirimdeki bağlantı ?durum=eslesmeyen kullanır; mağaza ürünü ?durum=magaza) */
type StatusFilter = "tumu" | "eslesmeyen" | "eslesen" | "hizmet" | "eski" | "magaza";
const FILTER_STATUS: Record<Exclude<StatusFilter, "tumu">, RowStatus> = { eslesmeyen: "unmatched", eslesen: "matched", hizmet: "service", eski: "legacy", magaza: "perakende" };
const FILTER_LABEL: Record<Exclude<StatusFilter, "tumu">, string> = { eslesmeyen: "Eşleşmeyen", eslesen: "Eşleşen", hizmet: "Hizmet", eski: "Eski ürün", magaza: "Mağaza ürünü" };
/** "Temizle" düğmesinin sıfırladığı adres anahtarları (sıralama ve ay korunur) */
const FILTER_KEYS = ["ara", "durum"];

type SortKey = "ad" | "adet" | "ciro" | "maliyet" | "kom" | "kar" | "marj";
const COMPARE: Record<SortKey, (a: SalesRow, b: SalesRow) => number> = {
  ad: (a, b) => a.posName.localeCompare(b.posName, "tr"),
  adet: (a, b) => a.qty - b.qty,
  // İndirimden önceki tutar (Brüt sütunu): ModPOS satırında ciro, AsilPOS'ta brüt (bilinmiyorsa ciro)
  ciro: (a, b) => (discountColumns(a).before ?? a.revenue) - (discountColumns(b).before ?? b.revenue),
  maliyet: (a, b) => a.cost - b.cost,
  kom: (a, b) => a.commission - b.commission,
  kar: (a, b) => a.grossProfit - b.grossProfit,
  marj: (a, b) => a.margin - b.margin,
};
/** Varsayılan: rapordaki sıra (içe aktarılan dosyadaki gibi) */
const REPORT_ORDER = "rapor";
const SORT_OPTIONS: { value: string; label: string }[] = [
  { value: REPORT_ORDER, label: "Rapor sırası" },
  { value: "ciro-azalan", label: "Ciro: yüksekten düşüğe" },
  { value: "kar-azalan", label: "Brüt kâr: yüksekten düşüğe" },
  { value: "kar-artan", label: "Brüt kâr: düşükten yükseğe" },
  { value: "marj-artan", label: "Marj: düşükten yükseğe" },
  { value: "marj-azalan", label: "Marj: yüksekten düşüğe" },
  { value: "adet-azalan", label: "Adet: çoktan aza" },
  { value: "maliyet-azalan", label: "Maliyet: yüksekten düşüğe" },
  { value: "ad-artan", label: "Ad: A → Z" },
];

/** ?sirala=ciro-azalan -> { key: "ciro", dir: "desc" }; tanınmayan değer rapor sırası */
function parseSort(v: string): { key: SortKey; dir: "asc" | "desc" } | null {
  const [k, d] = v.split("-");
  if (!(k in COMPARE)) return null;
  return { key: k as SortKey, dir: d === "artan" ? "asc" : "desc" };
}

/**
 * Satır içi eşleşme düğmesi: masaüstünde 32px, dokunmatikte 40px. 160px'te kesilir (tablo 1280px ekranda
 * yatay kaymadan sığsın); uzun adda kesilen ürün adıdır, boy (· M / · L) her zaman görünür.
 */
const MATCH_BTN =
  "inline-flex h-8 max-w-40 cursor-pointer items-center gap-1.5 rounded-full px-3 text-left text-[13px] font-medium transition-colors pointer-coarse:h-11 max-md:rounded-2xl " +
  // Telefondaki kartta tam genişliğe kadar uzar, uzun ad alt satıra geçer (kesilmez)
  "max-md:h-auto max-md:min-h-11 max-md:max-w-full max-md:py-2";

const MATCH_TONE = {
  matched: "bg-surface text-ink ring-1 ring-inset ring-line-strong hover:ring-ink/25",
  unmatched: "bg-warn-soft text-warn ring-1 ring-inset ring-warn/25 hover:ring-warn/50",
  service: "bg-info-soft text-info ring-1 ring-inset ring-info/20 hover:ring-info/40",
  // Eski ürün: karar verilmiş (eşleşmeyen sayılmaz) ama maliyeti hâlâ tahmini; sakin, kesik çizgili
  legacy: "bg-surface text-ink-soft outline-1 -outline-offset-1 outline-dashed outline-line-strong hover:outline-ink/30",
  // Mağaza ürünü (PN07): eşleştirilmez, rozet (düğme değil)
  perakende: "bg-info-soft text-info ring-1 ring-inset ring-info/20",
} as const;

type Totals = { qty: number; revenue: number; net: number; cost: number; commission: number; grossProfit: number; margin: number };
type Optimistic =
  | { kind: "match"; id: number; productId: number | null; isService: boolean; label: string | null; noRecipe: boolean }
  | { kind: "legacy"; id: number }
  | { kind: "delete"; id: number };

/** Tablo başlığı: kalın ad + altında küçük birim/açıklama satırı (sütunlar dar kalsın, birim görünsün) */
function HeadLabel({ children, sub, wrap }: { children: ReactNode; sub?: string; wrap?: boolean }) {
  return (
    <>
      {children}
      {sub ? <span className={cn("block text-xs font-normal text-ink-mute", wrap && "whitespace-normal")}>{sub}</span> : null}
    </>
  );
}

/** Ürün adı kesilebilir, boyu kesilmez ("Ice White Choc. Mo… · M"); telefondaki kartta ad alt satıra geçer */
function NameSize({ name, size }: { name: string; size?: string }) {
  return (
    <>
      <span className="truncate max-md:whitespace-normal max-md:break-words">{name}</span>
      {size ? <span className="-ml-1 shrink-0">· {size}</span> : null}
    </>
  );
}

/**
 * Kâr marjı (bir ondalıklı yüzde) ve üç renkli ölçek: ayın en düşük marjı kırmızı, ortancası
 * sarı, en yükseği yeşil. Ölçeğe yalnızca reçeteli ürüne bağlı satırlar girer; HİZMET ve eşleşmeyen
 * (maliyeti tahmini) satırlar renksiz gösterilir.
 */
function MarginPill({ row, scale }: { row: SalesRow; scale: MarginScale | null }) {
  const colored = scale && inMarginScale(row);
  const level = colored ? marginLevelLabel(row.margin, scale) : null;
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center rounded-lg px-1.5 text-[13px] font-medium tabular",
        colored ? "text-ink" : "text-ink-mute",
        !colored && "ring-1 ring-inset ring-line-strong",
        row.grossProfit < 0 && "text-bad",
      )}
      style={colored ? { backgroundColor: marginColor(row.margin, scale) } : undefined}
      title={
        row.isService
          ? "HİZMET: maliyetsiz"
          : !row.matched
            ? row.legacy
              ? "Eski ürün: maliyet tahmini (ortalama oran); ölçeğe girmez"
              : row.perakende
                ? "Mağaza ürünü: maliyet tahmini (ortalama oran); ölçeğe girmez"
                : "Maliyet tahmini (ortalama oran); ölçeğe girmez"
            : row.noRecipe
              ? "Ürünün reçetesi boş: maliyet tahmini (ortalama oran); ölçeğe girmez"
              : (level ?? undefined)
      }
    >
      {pct(row.margin, 1)}
      {level ? <span className="sr-only"> · {level}</span> : null}
    </span>
  );
}

export function SalesTable({
  rows: serverRows,
  products,
  mappings,
  month,
  asilposMonth = false,
  lineBranches,
  totals,
  categories,
  pendingNew,
  siteBound,
  siteItems,
  eslestirilir = true,
}: {
  /** Ürün eşleştirme açık mı: şubelerle sınırlı yöneticide yalnız bütün Türk lirası şubeleri onunsa (ad hafızası ve katalog ortak) */
  eslestirilir?: boolean;
  rows: SalesRow[];
  products: ProductOption[];
  /** POS adı hafızası (Satır ekle penceresinde "otomatik bağlanacak" ipucu için) */
  mappings: MappingLite[];
  month: string;
  /** Ayın tamamı AsilPOS'tan (geçiş gününden sonra): elle ModPOS satırı eklenmez */
  asilposMonth?: boolean;
  /**
   * "Satır ekle"nin yazabileceği şubeler (docs/SUBE.md › Yazarken hangi şube): tek şubede o şube; "Tümü"de birden
   * çoksa pencere şubeyi sorar (varsayılan yok). Boşsa satır eklenmez (online kanal; ayı AsilPOS'tan gelen şube)
   */
  lineBranches: BranchOption[];
  totals: Totals;
  /** "Yeni ürün aç" ve "Panelde ürün aç (siteden)" penceresinin kategorileri */
  categories: { id: number; name: string }[];
  /** Bekleyen yeni ürün önerileri (aynı ad + boyda öneri varken ürün açılmaz) */
  pendingNew: { name: string; size: "M" | "L" | "Tek"; by: string | null }[];
  /**
   * Görünümün şubesi siteye bağlı mı (siteBagli; src/lib/branch-features.ts): yalnız o zaman "Panelde ürün aç (siteden)"
   * ve açıklamadaki site cümlesi çıkar. Sitesiz şubede (satılan işletme) "site" sözü hiçbir yerde geçmez
   */
  siteBound: boolean;
  /** Site kalemi olan ürünsüz AsilPOS satırlarının kalemleri ve pencere ön dolumu (kalem kimliği → kalem, taslak) */
  siteItems: Record<string, { item: SiteMenuItem; draft: NewFromSiteDraft }>;
}) {
  const reduce = useCalmMotion();
  // Sayfadaki her eylem (eşleştirme, ay bilgisi, içe aktarma…) yenilemeyle yeni satır dizisi getirir
  useSettleScroll(serverRows);
  // Eşleştirme ve silme sunucu yanıtını beklemeden görünür; hata olursa satır eski haline döner
  // Eylem atarsa (ağ kesildi, panel güncellendi; E-51) iyimser satır geri döner ve bildirim çıkar
  const [, startTransition] = useActionTransition();
  const [rows, applyOptimistic] = useOptimistic(serverRows, (state: SalesRow[], a: Optimistic) =>
    a.kind === "delete"
      ? state.filter((r) => r.id !== a.id)
      : a.kind === "legacy"
        ? state.map((r) => (r.id === a.id ? { ...r, productId: null, isService: false, matched: false, noRecipe: false, productLabel: null, legacy: true } : r))
        : state.map((r) =>
            r.id === a.id
              ? { ...r, productId: a.productId, isService: a.isService, matched: !!a.productId && !a.isService, noRecipe: a.noRecipe, productLabel: a.label, legacy: false }
              : r,
          ),
  );
  const [rawFilter, setFilter] = useQueryState<string>("durum", "tumu");
  const [q, setQ] = useQueryText("ara");
  const [rawSort, setSort] = useQueryState<string>("sirala", REPORT_ORDER);
  const filter: StatusFilter = rawFilter in FILTER_STATUS ? (rawFilter as StatusFilter) : "tumu";
  const sort = parseSort(rawSort);
  const [picking, setPicking] = useState<SalesRow | null>(null);
  /** "Yeni ürün aç" ve "Panelde ürün aç (siteden)" pencereleri: eşleştirme penceresi kapanır, satır burada kalır */
  const [creating, setCreating] = useState<SalesRow | null>(null);
  const [siteOpening, setSiteOpening] = useState<SalesRow | null>(null);
  const [editing, setEditing] = useState<Partial<SalesRow> | null>(null);
  const [deleting, setDeleting] = useState<SalesRow | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const scale = useMemo(() => marginScale(serverRows.filter(inMarginScale).map((r) => r.margin)), [serverRows]);
  const suggestions = useMemo(() => (eslestirilir ? collectSuggestions(rows, products) : []), [rows, products, eslestirilir]);
  /** Rapora yanlışlıkla girmiş toplam satırları ("TOPLAM 2.543 441.955"): ciroyu iki kez sayar (yalnız ModPOS listesi) */
  const summaryRows = rows.filter((r) => r.asilposDays === null && isSummaryRow(r.posName));
  const hasAsilpos = rows.some((r) => r.asilposDays !== null);
  // Elle satır yalnız ModPOS listesi tutan şubeye (ayı AsilPOS'tan gelen şube lineBranches'ta yok)
  const canAdd = lineBranches.length > 0;

  // Durum çiplerinin sayaçları aramaya göre (arama yazılıyken "kaç eşleşmeyen var" görünsün)
  const searched = rows.filter((r) => matches(`${r.posName} ${r.productLabel ?? ""} ${r.note ?? ""}`, q));
  const counts = {
    unmatched: searched.filter((r) => rowStatus(r) === "unmatched").length,
    matched: searched.filter((r) => rowStatus(r) === "matched").length,
    service: searched.filter((r) => rowStatus(r) === "service").length,
    legacy: searched.filter((r) => rowStatus(r) === "legacy").length,
    perakende: searched.filter((r) => rowStatus(r) === "perakende").length,
  };
  const totalUnmatched = rows.filter((r) => rowStatus(r) === "unmatched").length;
  /** "Eski ürün" bırakılan satırlar: eşleşmeyen sayısından düşer, maliyetleri tahmini kalır */
  const totalLegacy = rows.filter((r) => rowStatus(r) === "legacy").length;
  /** Mağaza ürünleri (PN07): eşleşmeyen sayısından ayrı, eşleştirilmez */
  const totalPerakende = rows.filter((r) => rowStatus(r) === "perakende").length;
  const byStatus = filter === "tumu" ? searched : searched.filter((r) => rowStatus(r) === FILTER_STATUS[filter]);
  // Sıralama kararlı: eşit değerlerde rapor sırası korunur
  const visible = sort ? [...byStatus].sort((a, b) => (sort.dir === "asc" ? 1 : -1) * COMPARE[sort.key](a, b)) : byStatus;
  const paged = usePaged(visible, 25, `${month}|${filter}|${q}|${rawSort}`);
  const anyFilter = filter !== "tumu" || Boolean(q.trim());
  const sum = (f: (r: SalesRow) => number) => visible.reduce((a, r) => a + f(r), 0);
  // Süzgeç yokken sunucunun ay toplamı; varsa görünen satırların toplamı
  const shownTotals: Totals = anyFilter
    ? (() => {
        const net = sum((r) => r.net);
        const grossProfit = sum((r) => r.grossProfit);
        return {
          qty: sum((r) => r.qty),
          revenue: sum((r) => r.revenue),
          net,
          cost: sum((r) => r.cost),
          commission: sum((r) => r.commission),
          grossProfit,
          margin: net ? grossProfit / net : 0,
        };
      })()
    : totals;
  const totalsLabel = anyFilter ? `Süzülen ${num(visible.length)} satır` : "Ay toplamı";
  // İndirimden önce ve sonra (Brüt, İndirimli): görünen satırlardan; ModPOS satırı varken indirimden sonrası bilinmez
  const shownDiscount = discountTotals(anyFilter ? visible : rows);

  const toggleFilter = (f: StatusFilter) => setFilter(filter === f ? "tumu" : f);
  // Sayısal sütun: azalan → artan → rapor sırası; ad: A→Z → Z→A → rapor sırası
  const toggleSort = (key: SortKey) => {
    const first = key === "ad" ? "asc" : "desc";
    if (!sort || sort.key !== key) return setSort(`${key}-${first === "asc" ? "artan" : "azalan"}`);
    if (sort.dir === first) return setSort(`${key}-${first === "asc" ? "azalan" : "artan"}`);
    setSort(REPORT_ORDER);
  };
  const dirOf = (key: SortKey) => (sort?.key === key ? sort.dir : null);
  const sortValue = sort ? `${sort.key}-${sort.dir === "asc" ? "artan" : "azalan"}` : REPORT_ORDER;

  const clearFilters = () => {
    setQ("");
    clearQuery(FILTER_KEYS);
  };
  // Telefon: etkin süzgeçler çip olarak, seçimler alt sayfada
  const [sheetOpen, setSheetOpen] = useState(false);
  const chips: ActiveFilter[] = [];
  if (filter !== "tumu") chips.push({ key: "durum", label: FILTER_LABEL[filter], onRemove: () => setFilter("tumu") });
  if (sortValue !== REPORT_ORDER) {
    chips.push({ key: "sirala", label: SORT_OPTIONS.find((o) => o.value === sortValue)?.label ?? "Özel sıra", onRemove: () => setSort(REPORT_ORDER) });
  }

  /** Sayfa değişince listenin başına dön (alttaki sayfalamadan tıklanınca yeni sayfanın sonunda kalınmasın) */
  const toPage = (p: number) => {
    paged.setPage(p);
    const el = document.getElementById("satirlar");
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
  };

  function pick(row: SalesRow, v: { productId: number | null; isService: boolean }) {
    setPicking(null);
    const p = v.productId ? productById.get(v.productId) : undefined;
    keepScroll();
    startTransition(async () => {
      // Reçetesi boş ürün (maliyeti 0): sunucu yanıtına kadar da tahmini maliyetli satır gibi görünsün
      applyOptimistic({ kind: "match", id: row.id, ...v, label: p ? `${p.name} · ${p.size}` : null, noRecipe: !!p && !v.isService && !(p.cost > 0) });
      if (row.asilposDays !== null) {
        // AsilPOS satırı: bu ay toplamının satırları, o ayın aynı adlı ürünsüz satırları ve ad hafızası (başka aylardaki
        // ürünsüz satırlar da bağlanır; aynı adın başka ürüne bağlı satırı değişmez)
        const res = await matchAsilposName({
          month,
          posName: row.posName,
          productId: v.productId,
          isService: v.isService,
          current: { productId: row.productId, isService: row.isService },
        });
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success(v.isService ? "HİZMET olarak işaretlendi" : v.productId ? "Eşleştirildi" : "Eşleşme kaldırıldı", {
          description:
            v.productId || v.isService
              ? `“${row.posName}” bu ayın AsilPOS satırlarına uygulandı; sonraki gün sonlarında otomatik tanınacak.`
              : `“${row.posName}” bu ayın AsilPOS satırlarında ürünsüz kaldı ve hafızadan silindi.`,
        });
        return;
      }
      const res = await setLineMatch(row.id, v.productId, v.isService);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const others = res.data.others ? ` Aynı adlı ${num(res.data.others)} satır daha bağlandı.` : "";
      toast.success(v.isService ? "HİZMET olarak işaretlendi" : v.productId ? "Eşleştirildi" : "Eşleşme kaldırıldı", {
        description:
          v.productId || v.isService
            ? `“${row.posName}” sonraki aylarda otomatik tanınacak.${others}`
            : `“${row.posName}” hafızadan da silindi; sonraki raporlarda eşleşmemiş gelir.`,
      });
    });
  }

  /** "Eski ürün: tahmini maliyetle bırak": satır eşleşmeyen sayısından düşer, maliyeti tahmini kalır; "Eşleşmeyi kaldır" geri alır */
  function markLegacy(row: SalesRow) {
    setPicking(null);
    keepScroll();
    startTransition(async () => {
      applyOptimistic({ kind: "legacy", id: row.id });
      const res = await setLegacyMatch({ month, posName: row.posName, lineId: row.asilposDays === null ? row.id : null });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Eski ürün olarak bırakıldı", {
        description: `“${row.posName}” eşleşmeyen sayısından düşürüldü; maliyeti tahmini kalır, sonraki aylarda da böyle gelir. Geri almak için satıra tıklayıp “Eşleşmeyi kaldır”ı seçin.`,
      });
    });
  }

  function remove() {
    const target = deleting;
    if (!target) return;
    setDeleting(null);
    keepScroll();
    startTransition(async () => {
      applyOptimistic({ kind: "delete", id: target.id });
      const res = await deleteLine(target.id);
      if (!res.ok) toast.error(res.error);
      else toast.success("Satır silindi", { description: `${target.posName} · ${num(target.qty)} adet` });
    });
  }

  async function applySuggestions() {
    setBulkBusy(true);
    keepScroll();
    // ModPOS satırları satır kimliğiyle, AsilPOS'un ay toplamları POS adıyla (iki ayrı eylem)
    const modpos = suggestions.filter((x) => x.row.asilposDays === null);
    const laf = suggestions.filter((x) => x.row.asilposDays !== null);
    const results = await tryAction(async () =>
      [
        modpos.length ? await applyLineMatches(month, modpos.map((x) => ({ lineId: x.row.id, productId: x.product.id }))) : null,
        laf.length ? await applyAsilposMatches(month, laf.map((x) => ({ posName: x.row.posName, productId: x.product.id }))) : null,
      ].filter((r) => r !== null),
    );
    setBulkBusy(false);
    // Atılan eylem: pencere açık kalır, yeniden denenir
    if (!results) return;
    setBulkOpen(false);
    const done = results.flatMap((r) => (r.ok ? [r.data] : []));
    const [failed] = results.flatMap((r) => (r.ok ? [] : [r]));
    if (!done.length) return void (failed && toast.error(failed.error));
    const applied = done.reduce((a, d) => a + d.applied, 0);
    const skipped = done.reduce((a, d) => a + d.skipped, 0);
    toast.success(`${num(applied)} öneri uygulandı`, {
      description: skipped ? `${num(skipped)} satır bu arada değişmiş, atlandı.` : "Bu adlar sonraki aylarda otomatik tanınacak.",
    });
    if (failed) toast.error(failed.error);
  }

  /** Eşleşme düğmesi + (varsa) tek tıkla uygulanan değnekli öneri */
  const matchCell = (r: SalesRow) => {
    const status = rowStatus(r);
    const suggestion = status === "unmatched" ? suggestProduct(r.posName, products) : null;
    const product = status === "matched" && r.productId ? productById.get(r.productId) : undefined;
    // Mağaza ürünü: kasanın mağaza kataloğundan; panelin ürününe bağlanmaz (sunucu da bağlamaz), düğme değil rozet
    if (status === "perakende")
      return (
        <span className={cn(MATCH_BTN, "cursor-default", MATCH_TONE.perakende)} title="Kasanın mağaza kataloğundan gelen ürün; menüye bağlanmaz, eşleşmeyen sayılmaz">
          <Store size={13} className="shrink-0" aria-hidden="true" />
          <span className="truncate">Mağaza ürünü</span>
        </span>
      );
    if (!eslestirilir)
      return (
        <span className={cn(MATCH_BTN, "cursor-default", MATCH_TONE[status])} title="Ürün eşleştirme bütün şubelerin ortak kaydıdır; bütün şubeleri gören yönetici yapar">
          {status === "service" ? (
            <span className="truncate">HİZMET</span>
          ) : status === "legacy" ? (
            <span className="truncate">Eski ürün · tahmini</span>
          ) : product ? (
            <NameSize name={product.name} size={product.size} />
          ) : (
            <span className="truncate">{r.productLabel ?? "Eşleşmedi"}</span>
          )}
        </span>
      );
    return (
      <>
        <button
          type="button"
          onClick={() => setPicking(r)}
          className={cn(MATCH_BTN, MATCH_TONE[status])}
          title={
            status === "matched" && r.productLabel
              ? `${r.productLabel} · değiştirmek için tıklayın`
              : status === "legacy"
                ? "Eski ürün olarak bırakıldı (maliyet tahmini) · değiştirmek ya da geri almak için tıklayın"
                : "Ürünle eşleştir"
          }
        >
          {status === "service" ? (
            <span className="truncate">HİZMET</span>
          ) : status === "legacy" ? (
            <span className="truncate">Eski ürün · tahmini</span>
          ) : product ? (
            <NameSize name={product.name} size={product.size} />
          ) : (
            <span className="truncate">{r.productLabel ?? "Eşleşmedi — seç"}</span>
          )}
          <ChevronDown size={14} className="shrink-0 opacity-60" aria-hidden="true" />
        </button>
        {suggestion ? (
          <button
            type="button"
            className={cn(MATCH_BTN, "bg-lime/25 text-good-ink hover:bg-lime/45")}
            onClick={() => pick(r, { productId: suggestion.id, isService: false })}
            title={`Önerilen eşleşmeyi uygula: ${suggestion.name} · ${suggestion.size}`}
          >
            <Wand2 size={13} className="shrink-0" aria-hidden="true" />
            <span className="sr-only">Önerilen eşleşmeyi uygula: </span>
            <NameSize name={suggestion.name} size={suggestion.size} />
          </button>
        ) : null}
      </>
    );
  };

  // AsilPOS'un ay toplamı salt okunur: düzenleme ve silme yok (gün sonu AsilPOS'ta düzeltilip yeniden gönderilir)
  const rowActions = (r: SalesRow, coarse?: boolean) =>
    r.asilposDays !== null ? null : (
      <>
        <IconButton label="Düzenle" onClick={() => setEditing(r)} className={coarse ? "pointer-coarse:size-11" : undefined}>
          <Pencil size={15} />
        </IconButton>
        <IconButton label="Sil" tone="danger" onClick={() => setDeleting(r)} className={coarse ? "pointer-coarse:size-11" : undefined}>
          <Trash2 size={15} />
        </IconButton>
      </>
    );
  /** AsilPOS satırının kaynağı (adın altında) */
  const asilposNote = (r: SalesRow) =>
    r.asilposDays !== null ? (
      <>
        <p className="flex items-center gap-1 text-xs text-info" title="AsilPOS'un gün sonlarından, ay toplamı; salt okunur">
          <Store size={12} className="shrink-0" aria-hidden="true" />
          AsilPOS · {num(r.asilposDays)} gün{r.isAddon ? " · ek" : ""}
        </p>
        {r.magazaAdet !== undefined ? (
          <p className="text-xs text-ink-mute" title="Bu adet kasanın mağaza kataloğundan; ürünle eşleştirilince bağlanmaz, ayrı “Mağaza ürünü” satırı olarak kalır">
            {num(r.magazaAdet)} adedi mağaza ürünü, eşleştirilmez
          </p>
        ) : null}
      </>
    ) : null;

  return (
    // Telefonda üstteki sabit çubuğun (--mobile-top-h) altında kalmasın
    <Card id="satirlar" className="scroll-mt-[calc(var(--mobile-top-h)+1.5rem)]">
      <CardHeader
        icon={<ListChecks />}
        title={
          <span className="inline-flex items-center gap-1.5">
            Satış satırları <MatchInfoTip site={siteBound} />
          </span>
        }
        description={
          hasAsilpos
            ? "Eşleşmeyen satırlara menüden ürün seçin; seçim hatırlanır ve otomatik uygulanır. AsilPOS satırları salt okunur."
            : "Eşleşmeyen satırlara menüden ürün seçin; seçim hatırlanır ve sonraki aylarda otomatik uygulanır."
        }
        meta={
          rows.length ? (
            totalUnmatched ? (
              <button
                type="button"
                onClick={() => toggleFilter("eslesmeyen")}
                className="inline-flex cursor-pointer items-center gap-1.5 underline-offset-2 hover:underline pointer-coarse:min-h-11"
                aria-live="polite"
              >
                <span>Eşleşmeyen</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-warn tabular">
                  <CountUp value={totalUnmatched} kind="num" />
                </span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-good" aria-live="polite">
                <CircleCheck size={14} aria-hidden="true" /> {totalLegacy || totalPerakende ? "Eşleşmeyen satır kalmadı" : "Tüm satırlar eşleşti"}
                {totalLegacy ? (
                  <button type="button" onClick={() => toggleFilter("eski")} className="cursor-pointer text-ink-mute underline-offset-2 hover:underline pointer-coarse:min-h-11">
                    · {num(totalLegacy)} eski ürün (tahmini)
                  </button>
                ) : null}
                {totalPerakende ? (
                  <button type="button" onClick={() => toggleFilter("magaza")} className="cursor-pointer text-ink-mute underline-offset-2 hover:underline pointer-coarse:min-h-11">
                    · {num(totalPerakende)} mağaza ürünü
                  </button>
                ) : null}
              </span>
            )
          ) : null
        }
        actions={
          <>
            {suggestions.length ? (
              <Button size="sm" variant="accent" onClick={() => setBulkOpen(true)} className="pointer-coarse:h-11">
                <Wand2 size={15} /> {num(suggestions.length)} öneriyi uygula
              </Button>
            ) : null}
            {/* Asıl yol içe aktarma; elle satır ikincil eylem (AsilPOS ayında yok: satırlar gün sonlarından) */}
            {canAdd ? (
              <Button size="sm" variant="secondary" onClick={() => setEditing({ posName: "", qty: 1, revenue: 0 })} className="pointer-coarse:h-11">
                <Plus size={16} /> Satır ekle
              </Button>
            ) : null}
          </>
        }
      />
      {summaryRows.length ? (
        // Satır başına eylem (sil): Ayrıntı açık başlar
        <Notice
          tone="bad"
          risk="para"
          live="assertive"
          defaultOpen
          className="mx-5 mb-3"
          title="Listede toplam satırı var: ciro ve kâr iki kat görünür"
          text="Silin."
        >
          <p>Ürün gibi sayıldığı için ay cirosu ve kâr iki kat görünür.</p>
          <ul className="flex flex-wrap gap-2 pt-0.5">
            {summaryRows.map((r) => (
              <li key={r.id}>
                <Button size="sm" variant="secondary" onClick={() => setDeleting(r)} className="text-bad pointer-coarse:h-11">
                  <Trash2 size={14} /> {r.posName} · {tl(r.revenue)}
                </Button>
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {rows.length ? (
        // Telefon: arama + "Süzgeç" düğmesi (durum ve sıralama alt sayfada)
        <div role="search" className="space-y-2.5 px-4 pb-3 md:hidden">
          <div className="flex items-center gap-2">
            <SearchField value={q} onChange={setQ} placeholder="Satır ara" label="Satırlarda ara: POS adı, ürün ya da not" shortcut={false} className="flex-1 [&_input]:h-11" />
            <FilterButton count={chips.length} onClick={() => setSheetOpen(true)} />
          </div>
          <ActiveFilters items={chips} />
          <p className="text-[13px] text-ink-mute tabular" aria-live="polite">
            {anyFilter ? (
              <>
                <span className="font-semibold text-ink">{num(visible.length)}</span> / {num(rows.length)} satır
              </>
            ) : (
              `${num(rows.length)} satır`
            )}
          </p>
        </div>
      ) : null}
      <Dialog
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Süzgeç ve sıralama"
        description={`${num(visible.length)} / ${num(rows.length)} satır gösteriliyor`}
        footer={
          <>
            <Button
              variant="ghost"
              className={SHEET_BTN}
              disabled={!chips.length && !q.trim()}
              onClick={() => {
                setQ("");
                clearQuery([...FILTER_KEYS, "sirala"]);
              }}
            >
              Temizle
            </Button>
            <Button className={SHEET_BTN} onClick={() => setSheetOpen(false)}>
              {visible.length ? `${num(visible.length)} satırı göster` : "Kapat"}
            </Button>
          </>
        }
      >
        <div className="space-y-4 pb-2 max-sm:[&_select]:h-12">
          <ChoiceList<StatusFilter>
            label="Eşleşme durumu"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "tumu", label: "Tümü", count: searched.length },
              { value: "eslesmeyen", label: "Eşleşmeyen", count: counts.unmatched },
              { value: "eslesen", label: "Eşleşen", count: counts.matched },
              { value: "hizmet", label: "Hizmet", count: counts.service },
              ...(totalLegacy ? [{ value: "eski" as const, label: "Eski ürün", count: counts.legacy }] : []),
              ...(totalPerakende ? [{ value: "magaza" as const, label: "Mağaza ürünü", count: counts.perakende }] : []),
            ]}
          />
          <Field label="Sıralama" htmlFor="s-m-sort">
            <Select id="s-m-sort" value={sortValue} onChange={(e) => setSort(e.target.value)}>
              {SORT_OPTIONS.some((o) => o.value === sortValue) ? null : <option value={sortValue}>Özel</option>}
              {SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Dialog>
      {rows.length ? (
        <FilterBar active={anyFilter} onClear={clearFilters} shown={visible.length} total={rows.length} unit="satır" className="px-5 pb-3 max-md:hidden">
          <SearchField value={q} onChange={setQ} placeholder="POS adı, ürün ya da not ara" label="Satırlarda ara" className="w-full sm:w-72" />
          <FilterChip active={filter === "eslesmeyen"} onToggle={() => toggleFilter("eslesmeyen")} count={counts.unmatched}>
            Eşleşmeyen
          </FilterChip>
          <FilterChip active={filter === "eslesen"} onToggle={() => toggleFilter("eslesen")} count={counts.matched}>
            Eşleşen
          </FilterChip>
          <FilterChip active={filter === "hizmet"} onToggle={() => toggleFilter("hizmet")} count={counts.service}>
            Hizmet
          </FilterChip>
          {totalLegacy ? (
            <FilterChip active={filter === "eski"} onToggle={() => toggleFilter("eski")} count={counts.legacy}>
              Eski ürün
            </FilterChip>
          ) : null}
          {totalPerakende ? (
            <FilterChip active={filter === "magaza"} onToggle={() => toggleFilter("magaza")} count={counts.perakende}>
              Mağaza ürünü
            </FilterChip>
          ) : null}
        </FilterBar>
      ) : null}

      {visible.length ? (
        <>
          {/* Telefon: kart listesi (geniş tablo 375px'te yalnız iki sütun gösterirdi) */}
          <ul className="divide-y divide-line-strong/70 border-t border-line md:hidden">
            {paged.slice.map((r) => {
              const status = rowStatus(r);
              const priceGap = r.menuPrice && r.avgPrice ? r.avgPrice / r.menuPrice - 1 : 0;
              return (
                <li key={r.id} className="px-4 py-3">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium break-words text-ink">{r.posName}</p>
                      {asilposNote(r)}
                      <p className="mt-0.5 text-[13px] text-ink-mute tabular">
                        {num(r.qty)} adet · {tl(r.revenue)}
                        {r.asilposDays !== null && r.gross !== null && Math.abs(r.gross - r.revenue) >= 0.005 ? ` · indirimden önce ${tl(r.gross)}` : ""}
                      </p>
                      {Math.abs(priceGap) > 0.03 ? (
                        <p className="text-xs text-warn tabular">
                          ort. {tl(r.avgPrice)} · menüden {priceGap > 0 ? "+" : ""}
                          {pct(priceGap, 0)}
                        </p>
                      ) : null}
                      {r.note ? <p className="text-xs break-words text-ink-mute">{r.note}</p> : null}
                    </div>
                    <div className="shrink-0 text-right tabular">
                      <p className={cn("font-semibold", r.grossProfit < 0 ? "text-bad" : "text-ink")}>{tl(r.grossProfit)}</p>
                      <p className="mt-0.5 flex items-center justify-end gap-1.5 text-xs text-ink-mute">
                        brüt kâr <MarginPill row={r} scale={scale} />
                      </p>
                      <p className={cn("text-xs", status === "unmatched" || status === "legacy" || r.noRecipe ? "text-warn" : "text-ink-mute")}>
                        maliyet {tl(r.cost)}
                        {status === "unmatched" ? " (tahmini)" : status === "legacy" ? " (tahmini, eski ürün)" : status === "perakende" ? " (tahmini, mağaza ürünü)" : r.noRecipe ? " (tahmini, reçete boş)" : ""}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2 flex items-start gap-2">
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">{matchCell(r)}</div>
                    <div className="flex shrink-0 gap-1.5">{rowActions(r, true)}</div>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-line-strong px-5 py-3 text-sm font-semibold md:hidden">
            <span>
              {totalsLabel}
              <span className="block text-xs font-normal text-ink-mute tabular">
                {num(shownTotals.qty)} adet · {tl(shownTotals.revenue)}
              </span>
            </span>
            <span className="text-right tabular">
              <span className={cn(shownTotals.grossProfit < 0 && "text-bad")}>{tl(shownTotals.grossProfit)}</span>
              <span className="block text-xs font-normal text-ink-mute">brüt kâr · marj {pct(shownTotals.margin, 1)}</span>
            </span>
          </div>

          <TableWrap className="max-md:hidden">
            <Table>
              <THead>
                <tr>
                  <TH sticky>
                    <SortButton dir={dirOf("ad")} onClick={() => toggleSort("ad")}>
                      POS ürün adı
                    </SortButton>
                  </TH>
                  <TH>
                    <span className="inline-flex items-center gap-1.5">
                      Eşleşen ürün
                      <MatchInfoTip site={siteBound} />
                    </span>
                  </TH>
                  <TH numeric>
                    <SortButton numeric dir={dirOf("adet")} onClick={() => toggleSort("adet")}>
                      Adet
                    </SortButton>
                  </TH>
                  <TH numeric>
                    <HeadLabel sub="indirimden önce">
                      <span className="inline-flex items-center gap-1.5">
                        <InfoTip text="KDV dahil, indirimden önceki liste değeri; brütsüz gelen eski günde boş. Ortalama satış fiyatı menü fiyatından %3'ten fazla saparsa uyarı görünür." />
                        <SortButton numeric dir={dirOf("ciro")} onClick={() => toggleSort("ciro")}>
                          Brüt
                        </SortButton>
                      </span>
                    </HeadLabel>
                  </TH>
                  <TH numeric>
                    <HeadLabel sub="indirimden sonra">
                      <span className="inline-flex items-center gap-1.5">
                        <InfoTip text="KDV dahil; adisyonun indirimi satırlara bölünür. Altındaki “KDV hariç” hesaba giren cironun KDV hariç tutarı." />
                        İndirimli
                      </span>
                    </HeadLabel>
                  </TH>
                  <TH numeric>
                    <HeadLabel sub="malzeme + ambalaj" wrap>
                      <span className="inline-flex items-center gap-1.5">
                        <InfoTip text="Eşleşenlerde adet × birim maliyet; eşleşmeyenlerde ve reçetesi boş ürüne bağlı satırlarda net ciro × ortalama maliyet oranı (turuncu, tahmini). Birim maliyet bugünkü reçete ve hammadde fiyatlarıyla hesaplanır (yenileme maliyeti): geçmiş bir ayda da bugünün maliyetidir. Gelir-gider'in mal maliyeti faturalardan ve ay sonu sayımından gelir, sonraki zamla değişmez." />
                        <SortButton numeric dir={dirOf("maliyet")} onClick={() => toggleSort("maliyet")}>
                          Maliyet
                        </SortButton>
                      </span>
                    </HeadLabel>
                  </TH>
                  <TH numeric title="POS (kart) komisyonu">
                    <HeadLabel sub="POS kartı">
                      <SortButton numeric dir={dirOf("kom")} onClick={() => toggleSort("kom")}>
                        Kom.
                      </SortButton>
                    </HeadLabel>
                  </TH>
                  <TH numeric>
                    <SortButton numeric dir={dirOf("kar")} onClick={() => toggleSort("kar")}>
                      Brüt kâr
                    </SortButton>
                  </TH>
                  <TH numeric>
                    <HeadLabel sub="kâr ÷ net">
                      <span className="inline-flex items-center gap-1.5">
                        <InfoTip text="Kâr marjı renk ölçeği: bu ayın en düşük marjı kırmızı, ortancası sarı, en yükseği yeşil. Ölçeğe reçeteli ürünler girer; HİZMET, eşleşmeyen ve reçetesi boş ürüne bağlı (maliyeti tahmini) satırlar renksizdir." />
                        <SortButton numeric dir={dirOf("marj")} onClick={() => toggleSort("marj")}>
                          Marj
                        </SortButton>
                      </span>
                    </HeadLabel>
                  </TH>
                  <TH className="w-px px-2">
                    <span className="sr-only">İşlemler</span>
                  </TH>
                </tr>
              </THead>
              <motion.tbody
                key={`${filter}|${rawSort}|${paged.page}`}
                initial={reduce ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={reduce ? { duration: 0 } : { duration: 0.2, ease: EASE_OUT }}
              >
                {paged.slice.map((r) => {
                  const status = rowStatus(r);
                  const priceGap = r.menuPrice && r.avgPrice ? r.avgPrice / r.menuPrice - 1 : 0;
                  const product = r.productId ? productById.get(r.productId) : undefined;
                  const cols = discountColumns(r);
                  return (
                    <TR key={r.id}>
                      <TD sticky className="max-w-64 min-w-36 sm:min-w-40">
                        <div className="flex items-center gap-3">
                          {/* Dar masaüstünde (1280–1536px) ad için yer açılsın: karo yalnız geniş ekranda */}
                          <IconTile
                            className="max-2xl:hidden"
                            tone={status === "matched" ? toneFor(product?.category ?? r.posName) : status === "service" ? 2 : 1}
                          >
                            {status === "matched" ? <Coffee /> : status === "service" ? <Mic /> : status === "legacy" ? <Archive /> : status === "perakende" ? <Store /> : <CircleHelp />}
                          </IconTile>
                          <div className="min-w-0">
                            <p className="font-medium break-words">{r.posName}</p>
                            {asilposNote(r)}
                            {r.note ? (
                              <p className="truncate text-xs text-ink-mute" title={r.note}>
                                {r.note}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </TD>
                      <TD className="min-w-44">
                        <div className="flex flex-col items-start gap-1.5">{matchCell(r)}</div>
                      </TD>
                      <TD numeric>{num(r.qty)}</TD>
                      <TD numeric>
                        {cols.before === null ? <span className="text-ink-mute">–</span> : tl(cols.before)}
                        {cols.after === null ? <span className="block text-xs text-ink-mute">KDV hariç {tl(r.net)}</span> : null}
                        {Math.abs(priceGap) > 0.03 ? (
                          <span className="block text-[11px] text-warn" title="Ortalama satış fiyatı menü fiyatından farklı">
                            ort. {tl(r.avgPrice)} ({priceGap > 0 ? "+" : ""}
                            {pct(priceGap, 0)})
                          </span>
                        ) : null}
                      </TD>
                      <TD numeric>
                        {cols.after === null ? (
                          <span className="text-ink-mute" title="Eski kasa ürün listesinde satır başına indirim bilinmez">
                            –
                          </span>
                        ) : (
                          <>
                            {tl(cols.after)}
                            <span className="block text-xs text-ink-mute">KDV hariç {tl(r.net)}</span>
                          </>
                        )}
                      </TD>
                      <TD numeric className={cn((status === "unmatched" || status === "legacy" || r.noRecipe) && "text-warn")}>
                        {tl(r.cost)}
                        {status === "unmatched" ? (
                          <span className="block text-xs">tahmini</span>
                        ) : status === "legacy" ? (
                          <span className="block text-xs" title="Eski ürün: maliyet net ciro × ortalama maliyet oranı">
                            tahmini · eski ürün
                          </span>
                        ) : status === "perakende" ? (
                          <span className="block text-xs text-ink-mute" title="Mağaza ürünü: maliyet net ciro × ortalama maliyet oranı">
                            tahmini · mağaza ürünü
                          </span>
                        ) : r.noRecipe ? (
                          <span className="block text-xs" title="Ürünün reçetesi boş: maliyet net ciro × ortalama maliyet oranı">
                            tahmini · reçete boş
                          </span>
                        ) : (
                          <span className="block text-xs text-ink-mute">birim {r.unitCost !== null ? tl(r.unitCost, 2) : "–"}</span>
                        )}
                      </TD>
                      <TD numeric>{tl(r.commission)}</TD>
                      <TD numeric>
                        <span className={cn(r.grossProfit < 0 ? "text-bad" : "font-medium")}>{tl(r.grossProfit)}</span>
                      </TD>
                      <TD numeric>
                        <MarginPill row={r} scale={scale} />
                      </TD>
                      <TD className="px-2">
                        <div className="flex justify-end gap-1">{rowActions(r)}</div>
                      </TD>
                    </TR>
                  );
                })}
              </motion.tbody>
              <tfoot>
                <TFootRow>
                  <TD sticky>{totalsLabel}</TD>
                  <TD />
                  <TD numeric>{num(shownTotals.qty)}</TD>
                  <TD numeric>
                    {tl(shownDiscount.before)}
                    {shownDiscount.after === null ? <span className="block text-xs font-normal text-ink-mute">KDV hariç {tl(shownTotals.net)}</span> : null}
                  </TD>
                  <TD numeric>
                    {shownDiscount.after === null ? (
                      <span className="font-normal text-ink-mute" title="Eski kasa ürün listesinde satır başına indirim bilinmez">
                        –
                      </span>
                    ) : (
                      <>
                        {tl(shownDiscount.after)}
                        <span className="block text-xs font-normal text-ink-mute">KDV hariç {tl(shownTotals.net)}</span>
                      </>
                    )}
                  </TD>
                  <TD numeric>{tl(shownTotals.cost)}</TD>
                  <TD numeric>{tl(shownTotals.commission)}</TD>
                  <TD numeric>
                    <span className={cn(shownTotals.grossProfit < 0 && "text-bad")}>{tl(shownTotals.grossProfit)}</span>
                  </TD>
                  <TD numeric>{pct(shownTotals.margin, 1)}</TD>
                  <TD />
                </TFootRow>
              </tfoot>
            </Table>
          </TableWrap>
          <Pagination
            page={paged.page}
            pageCount={paged.pageCount}
            onChange={toPage}
            total={paged.total}
            unit="satır"
            // Telefonda 6 sayfa + oklar karta sığsın (sığmazsa alt satıra geçer, kartın dışına taşmaz)
            className="border-t border-line max-sm:px-3 [&>div]:flex-wrap max-sm:[&>div]:gap-1"
          />
        </>
      ) : rows.length ? (
        <div className="border-t border-line">
          <EmptyState
            icon={<ListChecks />}
            title={filter === "eslesmeyen" && !q.trim() ? "Eşleşmeyen satır kalmadı" : "Bu süzgece uyan satır yok"}
            description={
              q.trim()
                ? `“${q.trim()}” için sonuç bulunamadı. Aramayı kısaltın ya da süzgeci temizleyin.`
                : filter === "eslesmeyen"
                  ? "Bu aydaki bütün satırlar bir ürüne ya da HİZMET'e bağlı; maliyetler tahmin değil, reçeteden."
                  : "Seçili durumda satır yok."
            }
            action={
              <Button variant="secondary" onClick={clearFilters}>
                Süzgeci temizle
              </Button>
            }
          />
        </div>
      ) : asilposMonth ? (
        <EmptyState
          icon={<Store />}
          title="Bu ay AsilPOS'tan satış gelmedi"
          description="Ürün satışları her gün sonunda AsilPOS'tan kendiliğinden gelir. Gün sonu gelmediyse bağlantının durumuna Ayarlar › AsilPOS (kasa) kartından bakın."
          action={
            <ButtonLink href="/panel/ayarlar#asilpos" variant="secondary">
              <Store size={16} /> AsilPOS kartını aç
            </ButtonLink>
          }
        />
      ) : (
        <EmptyState
          icon={<Upload />}
          title="Bu ay için satış raporu yok"
          description={
            canAdd
              ? "Bu ayın eski kasa listesi yok. Düzeltme için satırları tek tek ekleyebilirsiniz."
              : "Bu ayda bu seçimde eski kasa satırı yok."
          }
          action={
            canAdd ? (
              <Button variant="secondary" onClick={() => setEditing({ posName: "", qty: 1, revenue: 0 })}>
                <Plus size={16} /> Satır ekle
              </Button>
            ) : undefined
          }
        />
      )}

      {picking ? (
        <ProductPicker
          key={picking.id}
          onClose={() => setPicking(null)}
          products={products}
          title={`${picking.posName} (${num(picking.qty)} adet)`}
          currentId={picking.productId}
          isService={picking.isService}
          onPick={(v) => pick(picking, v)}
          extras={{
            legacy: picking.legacy,
            open: !picking.matched && !picking.isService,
            site: siteBound,
            onNewProduct: () => {
              setCreating(picking);
              setPicking(null);
            },
            onLegacy: () => markLegacy(picking),
            // Yalnız siteye bağlı şubede, satırın site kalemi varsa ve kalemin taslağı (panelde bağlısı olmayan fiyatlar) çıkarılabildiyse
            onSiteProduct:
              siteBound && picking.siteMenuId && siteItems[picking.siteMenuId]
                ? () => {
                    setSiteOpening(picking);
                    setPicking(null);
                  }
                : undefined,
          }}
        />
      ) : null}
      {creating ? (
        <NewProductDialog
          key={creating.id}
          line={{ id: creating.id, asilposDays: creating.asilposDays, posName: creating.posName, qty: creating.qty, revenue: creating.revenue, gross: creating.gross }}
          month={month}
          categories={categories}
          products={products}
          pendingNew={pendingNew}
          onClose={() => setCreating(null)}
        />
      ) : null}
      {siteOpening && siteOpening.siteMenuId && siteItems[siteOpening.siteMenuId] ? (
        <SiteNewProductDialog
          key={siteOpening.id}
          item={siteItems[siteOpening.siteMenuId].item}
          draft={siteItems[siteOpening.siteMenuId].draft}
          categories={categories}
          products={products}
          pendingNew={pendingNew}
          covering={[]}
          onClose={() => setSiteOpening(null)}
          create={(input) => openSiteProductForSalesLine({ ...input, month, posName: siteOpening.posName, slot: siteOpening.siteSlot })}
          onCreated={(r, name) => {
            const mine = r.created.find((c) => c.slot === siteOpening.siteSlot);
            toast.success(`${name} açıldı${mine ? `; “${siteOpening.posName}” ona eşlendi` : ""}`, {
              description: mine
                ? "Reçete boş: maliyet, reçeteyi Ürünler'de girene dek tahmini görünür. Bu kalemin sonraki satışları adı değişse de kendiliğinden bu ürüne gider."
                : "Satırın boyu açılmadı; satırı listeden ürünle eşleştirin. Reçeteyi Ürünler'de girebilirsiniz.",
            });
          }}
        />
      ) : null}
      {editing ? <LineDialog line={editing} month={month} mappings={mappings} products={products} branches={lineBranches} onClose={() => setEditing(null)} /> : null}
      <Dialog
        open={bulkOpen}
        onClose={() => {
          if (!bulkBusy) setBulkOpen(false);
        }}
        title={`${num(suggestions.length)} öneri uygulansın mı?`}
        description="Adı menüdeki ürünle birebir tutan satırlar bağlanır ve hafızaya yazılır. Yanlış olanı sonra tıklayıp değiştirebilirsiniz."
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setBulkOpen(false)} disabled={bulkBusy} data-autofocus>
              Vazgeç
            </Button>
            <Button onClick={applySuggestions} disabled={bulkBusy || !suggestions.length}>
              {bulkBusy ? "Uygulanıyor…" : `${num(suggestions.length)} eşleşmeyi uygula`}
            </Button>
          </>
        }
      >
        <ul className="scroll-thin max-h-80 divide-y divide-line overflow-y-auto overscroll-contain rounded-card bg-surface text-sm ring-1 ring-line-strong">
          {suggestions.map(({ row, product }) => (
            <li key={row.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-2">
              <span className="min-w-0 font-medium break-words text-ink">{row.posName}</span>
              <span className="text-ink-quiet" aria-hidden="true">
                →
              </span>
              <span className="sr-only">ile</span>
              <span className="text-ink-soft">
                {product.name} · {product.size}
              </span>
              <span className="ml-auto text-xs text-ink-mute tabular">
                {num(row.qty)} adet · {tl(row.revenue)}
              </span>
            </li>
          ))}
        </ul>
      </Dialog>
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        title="Satır silinsin mi?"
        confirmLabel="Satırı sil"
        description={
          deleting ? (
            <>
              <span className="font-medium text-ink">{deleting.posName}</span> ({num(deleting.qty)} adet · {tl(deleting.revenue)}) bu aydan silinir.
              Eşleştirme hafızası silinmez; bu ad bir sonraki raporda yine tanınır.
            </>
          ) : null
        }
      />
    </Card>
  );
}

/** Boş değil ama sayı olarak okunamayan değer */
const badNumber = (t: string) => t.trim() !== "" && parseNumberTR(t) === null;

/**
 * Satır ekle / düzenle penceresi. Ciro sayfanın para birimiyle (P10a; `SayfaParasi` içinde): Kenya şubesinde etiket
 * "(KES)" ve kuruşsuz tutar (küsurat sunucuda da reddedilir, KESIRSIZ_TUTAR). Yabancı para birimli şubenin tablosu da
 * bunu kullanır (yabanci-satislar.tsx; `mappings` ve `products` boş: satır Türkiye ürünlerine bağlanmaz, P7)
 */
export function LineDialog({
  line,
  month,
  mappings,
  products,
  branches,
  onClose,
}: {
  line: Partial<SalesRow>;
  month: string;
  mappings: MappingLite[];
  products: ProductOption[];
  /** Yeni satırın şubesi: tekse o, birden çoksa pencere sorar (varsayılan yok); düzeltilen satır kendi şubesinde kalır */
  branches: BranchOption[];
  onClose: () => void;
}) {
  const para = useParaBicimi();
  const [branchId, setBranchId] = useState<string | null>(branches.length === 1 ? branches[0].id : null);
  const askBranch = !line.id && branches.length > 1;
  const [posName, setPosName] = useState(line.posName ?? "");
  const index = useMemo(() => createPosMappingIndex(mappings), [mappings]);
  const [qty, setQty] = useState(num(line.qty ?? 1, 2));
  const [revenue, setRevenue] = useState(line.revenue ? num(line.revenue, para.kesir, para.kesir) : "");
  const [note, setNote] = useState(line.note ?? "");
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const qtyNum = parseNumberTR(qty);
  const revNum = parseNumberTR(revenue) ?? 0;
  const bad = { qty: badNumber(qty) || (tried && !qty.trim()), revenue: badNumber(revenue) };
  const nameMissing = tried && !posName.trim();
  const isTotal = posName.trim() !== "" && isSummaryRow(posName);
  // Yeni satırda ya da eşleşmemiş satırın adı düzeltilirken hafızadaki eşleşme otomatik bağlanır
  const willLink = !line.matched && !line.isService && posName.trim() ? index.get(posName) : undefined;
  const linkProduct = willLink?.productId ? products.find((p) => p.id === willLink.productId) : undefined;
  const linkLabel = willLink?.isService ? "HİZMET" : linkProduct ? `${linkProduct.name} · ${linkProduct.size}` : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!posName.trim()) return toast.error("POS ürün adını girin"); // uyari-kodsuz: form
    if (isTotal) return toast.error("Toplam satırı ürün satırı olarak eklenmez (ciro iki kez sayılır)"); // uyari-kodsuz: form
    if (qtyNum === null || bad.revenue) return toast.error("Adet ve ciroyu kontrol edin"); // uyari-kodsuz: form
    if (kesirAsar(revNum, para)) return toast.error(KESIRSIZ_TUTAR); // uyari-kodsuz: form
    if (!line.id && !branchId) return toast.error(BRANCH_REQUIRED); // uyari-kodsuz: form
    setBusy(true);
    keepScroll();
    // Yeni satırda yanıt yolda kaybolursa satır yazılmış olabilir: "Kaydedilemedi" denmez, yenileyip bakması söylenir
    const res = await tryAction(() => saveLine({ id: line.id ?? null, month, posName, qty: qtyNum, revenue: revNum, note, branchId: line.id ? null : branchId }), {
      maybeSaved: !line.id,
    });
    setBusy(false);
    if (!res) return;
    if (!res.ok) return toast.error(res.error);
    const where = askBranch ? ` · ${branches.find((b) => b.id === branchId)?.name ?? ""}` : "";
    toast.success(line.id ? "Satır güncellendi" : "Satır eklendi", {
      description: `${posName.trim()} · ${num(qtyNum)} adet · ${para.tl(revNum, 2)}${where}${res.data.linked && linkLabel ? ` · ${linkLabel} ile eşleşti` : ""}`,
    });
    onClose();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={line.id ? "Satırı düzenle" : "Satır ekle"}
      description={line.id ? undefined : "Rapora girmemiş bir satışı elle ekleyin. Ad daha önce eşleştirildiyse ürün otomatik bağlanır."}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} className={SHEET_BTN}>
            Vazgeç
          </Button>
          <Button type="submit" form="sales-line-form" disabled={busy} className={SHEET_BTN}>
            {busy ? "Kaydediliyor…" : "Kaydet"}
          </Button>
        </>
      }
    >
      {/* Enter kaydeder, Esc kapatır; dokunmatikte alanlar 40px */}
      <form id="sales-line-form" onSubmit={submit} noValidate className={cn("space-y-4 pb-2", BIG_FIELDS)}>
        {askBranch ? (
          // "Tümü" seçili: satır hangi şubenin listesine yazılsın, varsayılan yok (sessizce Tuzla'ya inmez)
          <Field label="Hangi şubenin listesi" htmlFor="l-branch" error={tried && !branchId ? "Şube seçin" : undefined}>
            <Select id="l-branch" value={branchId ?? ""} onChange={(e) => setBranchId(e.target.value || null)} aria-invalid={(tried && !branchId) || undefined}>
              {branchId ? null : <option value="">Şube seçin</option>}
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field
          label="POS ürün adı"
          htmlFor="l-name"
          hint={
            linkLabel ? (
              <span className="inline-flex items-center gap-1 text-good">
                <Check size={12} aria-hidden="true" /> Hafızada: {linkLabel} ile otomatik eşleşir
              </span>
            ) : (
              "Kasadaki adıyla, ör. ICED AMERICANO MEDİUM (büyük/küçük harf fark etmez)"
            )
          }
          error={nameMissing ? "Ad girin" : isTotal ? "Bu bir toplam satırı; ürün satırı olarak eklenmez" : undefined}
        >
          <Input
            data-autofocus="always"
            id="l-name"
            value={posName}
            onChange={(e) => setPosName(e.target.value)}
            aria-invalid={nameMissing || isTotal || undefined}
            autoComplete="off"
          />
        </Field>
        <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
          <Field label="Adet" htmlFor="l-qty" error={bad.qty ? "Sayı girin" : undefined}>
            <NumberInput id="l-qty" value={qty} onChange={(e) => setQty(e.target.value)} onFocus={(e) => e.currentTarget.select()} aria-invalid={bad.qty || undefined} />
          </Field>
          <Field
            label={`Ciro, KDV dahil (${para.simge})`}
            htmlFor="l-rev"
            error={bad.revenue ? `Sayı girin (ör. ${para.kesir ? "1.250,50" : "1.250"})` : undefined}
            hint={qtyNum && revNum ? `Ortalama ${para.tl(revNum / qtyNum, 2)} / adet` : undefined}
          >
            <NumberInput
              id="l-rev"
              value={revenue}
              onChange={(e) => setRevenue(e.target.value)}
              placeholder={para.kesir ? "0,00" : "0"}
              aria-invalid={bad.revenue || undefined}
            />
          </Field>
        </div>
        <Field label="Not" htmlFor="l-note" hint="İsteğe bağlı, satırın altında görünür">
          <Input id="l-note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Eski kasa listesi (salt okunur)

/**
 * Eski kasa ürün listesi artık yüklenmez (MK4-c): AsilPOS ayları her gün sonunda kendiliğinden gelir, eski aylarda yüklenmiş
 * satırlar tabloda durur ve hesaba girer. Kart bunu söyler ve ayın durumunu özetler; hiçbir yazma düğmesi yoktur
 */
export function LegacyListNote({
  label,
  lineCount,
  asilposLines = 0,
  coveredThrough = null,
  listDays = null,
  asilpos = null,
  className,
}: {
  /** Ayın adı, ör. "Eylül 2026" */
  label: string;
  /** Ayın eski kasa (daha önce yüklenmiş) satırları */
  lineCount: number;
  /** Tablodaki AsilPOS satırları (geçiş ayı) */
  asilposLines?: number;
  /** Yüklü listenin son günü (süren ayda yüklendiyse); yoksa null */
  coveredThrough?: string | null;
  /** Liste kasa raporlarından kısa bir dönemi kapsıyorsa dönemi ("1–15 Kasım"); yoksa null */
  listDays?: string | null;
  /** AsilPOS'a geçildiyse ayın kaynağı: geçiş ayında listenin kapsadığı günler, AsilPOS ayında gelen günler */
  asilpos?: { source: "gecis"; note: string } | { source: "asilpos"; days: number; last: string | null } | null;
  className?: string;
}) {
  const hasLines = lineCount > 0;
  if (asilpos?.source === "asilpos") {
    return (
      <Card className={className}>
        <CardHeader icon={<Store />} title="AsilPOS'tan geliyor" description={`${label.split(" ")[0]} satışları her gün sonunda AsilPOS'tan kendiliğinden gelir.`} />
        <CardContent className="flex flex-1 flex-col gap-3 text-sm text-ink-soft">
          <Notice
            tone="neutral"
            title={
              asilpos.days && asilpos.last
                ? `${num(asilpos.days)} gün sonu geldi, son gün ${dayMonthTR(asilpos.last)}. Satırlar aşağıda; eşleşmeyen adları ürüne bağlayın.`
                : "Bu ay için henüz gün sonu gelmedi; geldikçe satırlar aşağıda görünür."
            }
          />
          <p className="text-[13px] text-ink-mute">
            Gelen ve gelmeyen günler, retler:{" "}
            <Link href="/panel/ayarlar#asilpos" className="font-medium text-ink underline-offset-2 hover:underline">
              Ayarlar › AsilPOS (kasa)
            </Link>
            .
          </p>
        </CardContent>
        {hasLines ? (
          <CardFooter className="mt-auto">
            <span>Bu aya yüklenmiş {num(lineCount)} satırlık eski kasa listesi sayılmıyor (ay AsilPOS&apos;tan); veri duruyor.</span>
          </CardFooter>
        ) : null}
      </Card>
    );
  }
  return (
    <Card className={className}>
      <CardHeader
        icon={<Archive />}
        title="Eski kasa listesi salt okunur"
        description="Eski aylarda yüklenmiş satırlar aşağıda durur ve hesaba girer."
      />
      <CardContent className="flex flex-1 flex-col gap-3 text-sm text-ink-soft">
        {asilpos?.source === "gecis" ? <Notice tone="neutral" size="sm" title={asilpos.note} /> : null}
        <p>
          {hasLines
            ? `Bu ayda ${num(lineCount)} ${asilposLines ? "eski kasa satırı" : "satır"} var${coveredThrough ? ` (${dayMonthTR(coveredThrough)} tarihine kadar)` : ""}${asilposLines ? `, ayrıca AsilPOS'tan ${num(asilposLines)} satır` : ""}.`
            : asilposLines
              ? `Bu ayda eski kasa ürün listesi yok; AsilPOS'tan ${num(asilposLines)} satır var.`
              : "Bu ayda satış satırı yok."}
          {hasLines && listDays
            ? ` Kasa raporları daha ileride: Genel bakış ve Tutarlılık listeye dayanan hesapları (günlük ortalama, POS cirosuyla karşılaştırma, sabit gider) ${listDays} günleriyle yapar.`
            : null}
        </p>
      </CardContent>
    </Card>
  );
}
