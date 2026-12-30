"use client";

import { Info, ListChecks, Pencil, Plus, Scale, SearchX, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { createContext, useContext, useOptimistic, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { tryAction, useActionTransition } from "@/components/ui/action-error";
import { useCalmMotion } from "@/components/ui/motion";
import { AnimatedNumber } from "@/components/akmanos/charts/animated-number";
import { EASE_OUT, SPRING_LAYOUT, SPRING_SWAP } from "@/components/akmanos/lib/motion-ease";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink, IconButton } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { clearQuery, FilterBar, FilterChip, matches, SearchField, useQueryState, useQueryText } from "@/components/ui/filters";
import { Checkbox, Field, Input, NumberInput, Select, Textarea } from "@/components/ui/form";
import { EmptyState, InfoTip } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { Pagination, usePaged } from "@/components/ui/pagination";
import { Segmented } from "@/components/ui/segmented";
import { SortButton, Table, TableWrap, TD, TFootRow, TH, THead, TR } from "@/components/ui/table";
import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { ESKI_KASA, kasaAdi, kasaCumlede } from "@/lib/asilpos/kasa-adi";
import { birimAdi, miktarBirimi } from "@/lib/dil/birim";
import { okunanMiktar } from "@/lib/dil/okunan-miktar";
import { dayTR } from "@/lib/format";
import type { MonthKasa } from "@/lib/asilpos/kasa";
import type { SalesSource } from "@/lib/sales-source";
import { cn } from "@/lib/utils";
import { HOLDS_HREF } from "@/lib/price-hold";
import { deleteFinding, saveFinding, setFindingResolved, setNoPurchase, setPurchaseQty } from "@/server/actions/consistency";
import { MANAGED_QTY_NOTE, NO_PURCHASE_NOTE } from "@/lib/purchase-notes";

import { alinanCevir, alinanHatasi, alinanOku, alinanYazisi } from "./alinan-kutusu";
import { bolumKaydi, bolumYazisi, yeniBulguBolumu } from "./bulgu-bolumu";
import { RATIO_BAD, RATIO_WARN, ratioGuide, scopeTotals, severityInfo, severityOf, tableScope, type StockCheck } from "./severity";
import { tutarlilikMetin } from "./tutarlilik-metin";

interface Row {
  ingredientId: number;
  name: string;
  unit: string;
  unitCost: number;
  /** Reçeteye göre beklenen tüketim: ModPOS satışları + laffogato.net online kafe siparişleri */
  usage: number;
  /** Bunun online kafe siparişlerinden gelen kısmı (menü bağlantısıyla eşlenen satırlar); yoksa 0 */
  onlineUsage: number;
  purchased: number | null;
  /** Bu ayın çarpanı onay bekleyen faturaları: alınana girmedi, oran / fark / sapma onaydan sonra */
  held: { invoices: number } | null;
  /** Bu ayın fiyatı reddedilen faturaları: alınana girmedi, bekleyen öneri yok; oran / fark / sapma alım yazılınca */
  rejected: { invoices: number } | null;
  /** Hammadde Paraşüt'teki bir ürüne bağlı (alımı faturadan gelir): faturası yoksa "Alım yok (0)" toplu düğmesi */
  linked: boolean;
  ratio: number | null;
  diffAmount: number | null;
  opening: number | null;
  closing: number | null;
  actualUsage: number | null;
  variance: number | null;
  varianceAmount: number | null;
  /** Devir − devreden (iki sayım varsa), alım bilinmeden stoktaki düşüş */
  stockDrop: number | null;
  /**
   * complete: sapma hesaplandı · needsPurchase: iki sayım var, alım eksik · held / rejected: alınana girmeyen fatura var
   * · noCount: sayım eksik
   */
  stock: StockCheck;
  /** Hammadde bir reçetede var mı */
  inRecipe: boolean;
  note: string | null;
  /** Personelin kaydettiği zayi + ikramın bu malzemeden tükettiği (malzemenin biriminde) */
  recorded: number;
  /** Sapmanın kayıtlı zayi / ikramla açıklanamayan kısmı × birim maliyet */
  unexplainedAmount: number | null;
}

/**
 * Beklenen tüketimin kaynağı: online kafe siparişlerinin payı varsa "ModPOS 1.200 · online 300" (`kasa` ayın kasası,
 * geçiş gününden itibaren "AsilPOS", geçiş ayında "Kasa"; denetim E-39)
 */
function UsageSplit({ row, kasa }: { row: Pick<Row, "usage" | "onlineUsage">; kasa: MonthKasa["short"] }) {
  const dil = useDil();
  const soz = useMetin(tutarlilikMetin);
  const { num } = useBicim();
  if (!row.onlineUsage) return null;
  return (
    <span className="block text-xs font-normal text-ink-mute" title={soz.kaynakIpucu(kasaAdi(kasa, dil))}>
      {soz.kaynakBolumu(kasaAdi(kasa, dil), num(row.usage - row.onlineUsage), num(row.onlineUsage))}
    </span>
  );
}

/** Reçetede olmayan ama stoktan düşen (ya da alınıp tükenen) hammadde */
const isUnreciped = (r: Row) => !r.inRecipe && r.stockDrop !== null && r.stockDrop + (r.purchased ?? 0) > 0;

type IngredientOption = { id: number; name: string; unit: string };
type SevFilter = "all" | "fark" | "buyuk";

// ---------------------------------------------------------------- Sayaçlar ve şeritler (sunucu sayfası da kullanır)

/**
 * AkmanOS AnimatedNumber ile sayan rakam: açılışta ve ay değişince yumuşakça sayılır.
 * Ekran okuyucu yalnızca son değeri duyar; hareket azaltıldığında sayaç doğrudan son değeri yazar.
 */
export function CountUp({ value, kind = "num" }: { value: number; kind?: "num" | "tl" }) {
  const { num, tl } = useBicim();
  const format = kind === "tl" ? (v: number) => tl(v) : (v: number) => num(v);
  return (
    <>
      <span aria-hidden="true">
        <AnimatedNumber value={value} format={format} />
      </span>
      <span className="sr-only">{format(value)}</span>
    </>
  );
}

/**
 * AkmanOS agent-limits-card'ın bölümlü paylaşım şeridi: alımı girilen malzemelerin
 * büyük fark / fark var / tutarlı dağılımı. Parçalar açılışta sırayla, yaylı hareketle dolar.
 */
export function SeverityBar({ big, diff, ok }: { big: number; diff: number; ok: number }) {
  const reduce = useCalmMotion();
  const derece = severityInfo(useDil());
  const { num } = useBicim();
  const total = big + diff + ok;
  if (!total) return null;
  const parts = [
    { key: "big" as const, n: big },
    { key: "diff" as const, n: diff },
    { key: "ok" as const, n: ok },
  ].filter((p) => p.n > 0);
  const summary = parts.map((p) => `${derece[p.key].label} ${num(p.n)}`).join(", ");
  return (
    <div className="flex flex-col gap-2">
      <div role="img" aria-label={summary} className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-surface">
        {parts.map((p, i) => (
          <motion.div
            key={p.key}
            className={cn("h-full min-w-0 rounded-full", derece[p.key].bar)}
            initial={reduce ? false : { width: 0, opacity: 0.6 }}
            animate={{ width: `${(p.n / total) * 100}%`, opacity: 1 }}
            transition={reduce ? { duration: 0 } : { ...SPRING_SWAP, delay: 0.12 + i * 0.05 }}
          />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-2.5 gap-y-1 text-[11px] leading-4 text-ink-mute" aria-hidden="true">
        {parts.map((p) => (
          <li key={p.key} className="inline-flex items-center gap-1">
            <span className={cn("size-1.5 rounded-full", derece[p.key].bar)} />
            {derece[p.key].label} <span className="font-medium text-ink tabular">{num(p.n)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** AkmanOS todo-list sayacı: rakam değişince eskisi yukarı, yenisi aşağıdan kayar */
function CountRoll({ value }: { value: number }) {
  const reduce = useCalmMotion() ?? false;
  const { num } = useBicim();
  const text = num(value);
  return (
    <span className="relative inline-flex h-[1.15em] overflow-hidden align-bottom">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={text}
          initial={reduce ? false : { y: "70%", opacity: 0 }}
          animate={{ y: "0%", opacity: 1 }}
          exit={reduce ? undefined : { y: "-70%", opacity: 0 }}
          transition={reduce ? { duration: 0 } : { duration: 0.28, ease: EASE_OUT }}
          className="inline-block tabular"
        >
          {text}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

// ---------------------------------------------------------------- Reçete ↔ fatura tablosu

function RatioBadge({ row }: { row: Row }) {
  const dil = useDil();
  const soz = useMetin(tutarlilikMetin);
  const { num } = useBicim();
  const derece = severityInfo(dil);
  if (row.held || row.rejected) {
    return (
      <span
        className="text-ink-mute"
        title={
          row.held
            ? soz.buAyinBirFaturasininCarpani
            : soz.buAyinFiyatiReddedilenFaturasi
        }
      >
        –
      </span>
    );
  }
  if (row.ratio === null) {
    // Ay içinde hiç kullanılmadığı hâlde alım varsa oran hesaplanamaz ama fark büyüktür
    return severityOf(row) === "big" ? (
      <Badge tone={derece.big.tone} dot title={derece.big.label}>
        {soz.kullanimYok}
      </Badge>
    ) : (
      <span className="text-ink-mute">–</span>
    );
  }
  const s = derece[row.ratio > RATIO_BAD ? "big" : row.ratio >= RATIO_WARN ? "diff" : "ok"];
  // 1×'in altı da tutarlıdır: alınandan fazlası önceki ayın stoğundan harcandı
  const title = row.ratio < 1 ? `${s.label} · ${ratioGuide(dil).below1}` : s.label;
  return (
    <Badge tone={s.tone} dot className="tabular" title={title}>
      {num(row.ratio, 2)}×<span className="sr-only">, {title}</span>
    </Badge>
  );
}

/** Hammaddeler'deki fiyat onayı kişiye açık mı (şubelerle sınırlı yöneticide kapalı olabilir): değilse bağlantısı çizilmez */
const OnayAcik = createContext(true);

/** Çarpanı onay bekleyen faturası olan malzemenin işareti: alınan eksik, Hammaddeler'deki fiyat onayına götürür */
function HeldNote({ row, compact }: { row: Row; compact?: boolean }) {
  const onayAcik = useContext(OnayAcik);
  const soz = useMetin(tutarlilikMetin);
  if (!row.held) return null;
  return (
    <span className={cn("inline-flex flex-col gap-0.5", compact ? "items-start" : "items-end")}>
      <Badge tone="amber" dot title={soz.buAyinFaturasininCarpani}>
        {soz.fiyatOnayiBekliyor}
      </Badge>
      {onayAcik ? (
        <Link href={HOLDS_HREF} className="-my-2 py-2 text-xs font-medium text-ink-soft underline underline-offset-2 hover:text-ink pointer-coarse:-my-3 pointer-coarse:py-3">
          {soz.faturaAlinanaGirmediOnaya(row.held.invoices)}
        </Link>
      ) : (
        <span className="text-xs font-medium text-ink-soft">{soz.faturaAlinanaGirmedi(row.held.invoices)}</span>
      )}
    </span>
  );
}

/**
 * Fiyatı reddedilen faturası alınana girmeyen malzemenin işareti (bekleyen öneri yok, onaya götürmez): o faturanın
 * çarpanı şüpheli kaldı; sahip ayın alımını faturaya bakıp Alınan'a yazar, sapma o zaman hesaplanır
 */
function RejectedNote({ row, compact }: { row: Row; compact?: boolean }) {
  const soz = useMetin(tutarlilikMetin);
  if (!row.rejected) return null;
  return (
    <span className={cn("inline-flex flex-col gap-0.5", compact ? "items-start" : "items-end")}>
      <Badge tone="amber" dot title={soz.buAyinFiyatiReddedilenFaturasiAlinan}>
        {soz.reddedilenGirmedi}
      </Badge>
      <span className="text-xs text-ink-soft">
        {soz.faturaMiktariAlinanA(row.rejected.invoices)}
      </span>
    </span>
  );
}

/**
 * Gerçek tüketim hücresi: hesaplandıysa değer; iki sayım var ama alım eksikse "Alım yok (0)" (tek dokunuş; bu ay hiç
 * alınmadıysa), faturasının çarpanı onay bekliyorsa onaya giden işaret, fiyatı reddedilen faturası varsa alımı yazma
 * işareti
 */
function ActualUsage({ row, month, compact }: { row: Row; month: string; compact?: boolean }) {
  const dil = useDil();
  const soz = useMetin(tutarlilikMetin);
  const { num } = useBicim();
  if (row.stock === "held") return <HeldNote row={row} compact={compact} />;
  if (row.stock === "rejected") return <RejectedNote row={row} compact={compact} />;
  if (row.stock === "needsPurchase")
    return (
      <span className={cn("inline-flex flex-col gap-1", compact ? "items-start" : "items-end")}>
        <Badge tone="amber" dot title={soz.ikiAyinSayimiVarGercek}>
          {soz.alimGirilmeli}
        </Badge>
        <NoPurchaseButton month={month} rows={[row]} />
      </span>
    );
  return <>{row.actualUsage === null ? "–" : miktarBirimi(num(row.actualUsage), row.unit, dil)}</>;
}

/**
 * Tutarlılık alanının şube kipi (şube ayrımı parça 5): alınan miktar şubeye seçilmiş faturalardan okunur; elle alım
 * (purchase_quantities) firmanındır, bu görünümde yazılmaz. Değer doluysa alım hücreleri düz metin, "Alım ekle",
 * "Alım yok (0)" ve düzenle düğmeleri yok; metin nedenini söyler
 */
const PurchasesReadOnly = createContext<string | null>(null);

/**
 * "Alım yok (0)": bu ay alınan miktarı girilmemiş malzemelere 0 yazar (setNoPurchase); sayım sapması hesaplanır. Tek
 * satırda doğrudan, toplu (faturası olmayan bağlı malzemeler) onayla. "Geri al" aynı satırları siler. Faturası sonradan
 * gelen ayın 0'ının yerine eşitleme faturadaki miktarı yazar.
 */
function NoPurchaseButton({ month, rows, bulk }: { month: string; rows: Row[]; bulk?: boolean }) {
  const readOnly = useContext(PurchasesReadOnly);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const soz = useMetin(tutarlilikMetin);
  const { num } = useBicim();
  const ids = rows.map((r) => r.ingredientId);
  async function write() {
    setBusy(true);
    const res = await tryAction(() => setNoPurchase(month, ids));
    setBusy(false);
    // Atılan eylem (E-51): bildirim çıktı; onay penceresi açık kalır, yeniden denenir
    if (!res) return;
    setConfirm(false);
    if (!res.ok) return void toast.error(res.error);
    const done = res.data.changed;
    if (!done.length) return void toast.message(soz.alimZatenGirilmisDegisiklik);
    const label = done.length === 1 ? (rows.find((r) => r.ingredientId === done[0])?.name ?? soz.malzeme) : soz.malzemeSayisi(num(done.length));
    toast.success(soz.alimYokYazildi(label), {
      description: soz.sayimSapmasiHesaplandi,
      action: {
        label: soz.geriAl,
        onClick: () => void tryAction(() => setNoPurchase(month, done, true)).then((r) => r && (r.ok ? toast.success(soz.alimYokGeriAlindi(label)) : toast.error(r.error))),
      },
    });
  }
  if (readOnly) return null;
  return (
    <>
      <Button
        size={bulk ? "sm" : "xs"}
        variant="secondary"
        disabled={busy}
        onClick={() => (bulk ? setConfirm(true) : void write())}
        title={soz.buAyHicAlinmadiysa}
        aria-label={bulk ? undefined : soz.alimYokYaz(rows[0]?.name ?? "")}
        className={cn(bulk ? "max-sm:w-full" : "pointer-coarse:min-h-11")}
      >
        {busy ? soz.yaziliyor : bulk ? soz.topluAlimYok(num(rows.length)) : soz.alimYok0}
      </Button>
      {confirm
        ? createPortal(
            <ConfirmDialog
              open
              onClose={() => setConfirm(false)}
              onConfirm={() => void write()}
              title={soz.alimYokSorusu(num(rows.length))}
              description={soz.buMalzemelerParasutTeki}
              confirmLabel={soz.alimYokOnay}
            />,
            document.body,
          )
        : null}
    </>
  );
}

function UnrecipedBadge({ row }: { row: Row }) {
  const soz = useMetin(tutarlilikMetin);
  if (!isUnreciped(row)) return null;
  return (
    <Badge tone="violet" title={soz.hicbirRecetedeYokAma}>
      {soz.recetesizTuketim}
    </Badge>
  );
}

/** Satır içi alınan miktar: Enter ya da odaktan çıkınca kaydeder, Esc geri alır; silmeden önce sorar */
function PurchaseCell({ month, row, className, id }: { month: string; row: Row; className?: string; id?: string }) {
  const readOnly = useContext(PurchasesReadOnly);
  const dil = useDil();
  const soz = useMetin(tutarlilikMetin);
  const { num } = useBicim();
  const saved = alinanYazisi(row.purchased, row.unit, dil);
  const [value, setValue] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  useYazimDili(dil, (yazildigi) => setValue(alinanCevir(value, row.purchased, row.unit, yazildigi, dil)));
  const invalid = alinanHatasi(value, row.unit, dil, soz.yalnizcaSayi) !== null;

  async function write(v: number | null) {
    setBusy(true);
    const res = await tryAction(() => setPurchaseQty(month, row.ingredientId, v));
    setBusy(false);
    // Kaydedilemeyen değer kutuda kalmaz (kaydedilmiş gibi görünmesin); atılan eylemin bildirimi tryAction'dan
    if (!res?.ok) {
      setValue(saved);
      if (res) toast.error(res.error);
      return;
    }
    if (v === null) {
      const prev = { qty: row.purchased, note: row.note };
      toast.success(soz.alimSilindi(row.name), {
        action:
          prev.qty === null
            ? undefined
            : {
                label: soz.geriAl,
                onClick: () => {
                  const qty = prev.qty!;
                  void tryAction(() => setPurchaseQty(month, row.ingredientId, qty, prev.note)).then((r) => {
                    if (!r) return;
                    if (!r.ok) return void toast.error(r.error);
                    setValue(alinanYazisi(qty, row.unit, dil));
                    toast.success(soz.alimGeriAlindi(row.name));
                  });
                },
              },
      });
    } else toast.success(soz.miktarKaydedildi(row.name, num(v, 2), birimAdi(row.unit, dil, num(v, 2))));
  }

  if (readOnly)
    return (
      <span id={id} title={readOnly} className={cn("inline-flex items-center justify-end tabular", className)}>
        {row.purchased === null ? "–" : num(row.purchased, 3)}
      </span>
    );
  return (
    <>
      <NumberInput
        id={id}
        value={value}
        disabled={busy}
        enterKeyHint="done"
        onChange={(e) => setValue(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => {
          const t = value.trim();
          // Değiştirilmediyse yazılmaz: yuvarlanmış değer kaydedilip satır Paraşüt eşitlemesinden kopmasın (Esc de buraya düşer)
          if (t === saved) return;
          const v = alinanOku(t, row.unit, dil);
          const hata = alinanHatasi(t, row.unit, dil, soz.yalnizcaSayi);
          if (hata) {
            toast.error(soz.gecerliMiktarGirin(row.name), { description: hata }); // uyari-kodsuz: form
            return setValue(saved);
          }
          if (v === row.purchased) return;
          // Boşaltmak satırı (ve yorumunu) siler: önce sorulur
          if (v === null) return setConfirmClear(true);
          void write(v);
        }}
        onKeyDown={(e) => {
          // preventDefault: boşaltılınca açılan onay penceresi aynı Enter'la ("Kapat"a basılmış gibi) hemen kapanmasın
          if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          }
          if (e.key === "Escape") {
            setValue(saved);
            requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
          }
        }}
        placeholder="—"
        aria-label={soz.alinanMiktarKutusu(row.name, birimAdi(row.unit, dil))}
        aria-invalid={invalid || undefined}
        className={cn("cell-input w-24", className)}
      />
      {/* Pencere gövdeye çizilir: tablo hücresinin sağa yaslama ve satır kaydırmama ayarları içine geçmesin */}
      {confirmClear
        ? createPortal(
            <ConfirmDialog
              open
              onClose={() => {
                setConfirmClear(false);
                setValue(saved);
              }}
              onConfirm={() => {
                setConfirmClear(false);
                void write(null);
              }}
              title={soz.alimSilinsinMi(row.name)}
              description={soz.alimSilAciklama(num(row.purchased, 3), birimAdi(row.unit, dil, num(row.purchased, 3)), row.note ? soz.veYorumu : "")}
              confirmLabel={soz.alimiSil}
            />,
            document.body,
          )
        : null}
    </>
  );
}

type SortKey = "ad" | "oran" | "fark" | "sapma";
type SortDir = "asc" | "desc";
/** Boş (null) değerler yöne bakılmaksızın sona */
const SORT_VALUE: Record<Exclude<SortKey, "ad">, (r: Row) => number | null> = {
  // Kullanım yokken alım varsa oran sonsuz büyük sayılır (en kötü)
  oran: (r) => r.ratio ?? (severityOf(r) === "big" ? Number.POSITIVE_INFINITY : null),
  fark: (r) => r.diffAmount,
  sapma: (r) => r.varianceAmount,
};
const SORT_LABEL = { ad: "adaGore", oran: "oranaGore", fark: "farkTutarinaGore", sapma: "sapmayaGore" } as const satisfies Record<SortKey, keyof ReturnType<typeof tutarlilikMetin>>;
/** Adresteki süzgeç anahtarları; "Temizle" bunları sıfırlar (sıralama kalır) */
const TABLE_KEYS = ["ara", "fark", "tum", "eksik"];

function parseSort(v: string): { key: SortKey; dir: SortDir } | null {
  const [k, d] = v.split("-");
  if (!["ad", "oran", "fark", "sapma"].includes(k)) return null;
  return { key: k as SortKey, dir: d === "asc" ? "asc" : "desc" };
}

function sortRows(rows: Row[], sort: { key: SortKey; dir: SortDir } | null): Row[] {
  if (!sort) return rows;
  const sign = sort.dir === "asc" ? 1 : -1;
  if (sort.key === "ad") return [...rows].sort((a, b) => sign * a.name.localeCompare(b.name, "tr"));
  const get = SORT_VALUE[sort.key];
  return [...rows].sort((a, b) => {
    const x = get(a);
    const y = get(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return sign * (x - y);
  });
}

/** Reçete ↔ fatura tablosu; şube kipinde alım hücreleri salt okunur (`readOnly`, PurchasesReadOnly) */
export function ConsistencyTable({ onayAcik = true, ...props }: Parameters<typeof ConsistencyTableBody>[0] & { onayAcik?: boolean }) {
  return (
    <PurchasesReadOnly.Provider value={props.readOnly ?? null}>
      <OnayAcik.Provider value={onayAcik}>
        <ConsistencyTableBody {...props} />
      </OnayAcik.Provider>
    </PurchasesReadOnly.Provider>
  );
}

function ConsistencyTableBody({
  month,
  monthLabel,
  rows,
  totalDiff,
  totalVariance,
  hasStock,
  hasComparison,
  ingredients,
  fire,
  kasa = ESKI_KASA,
  salesSource,
  readOnly = null,
}: {
  month: string;
  monthLabel: string;
  /** Şube kipinde alım elle yazılmaz (PurchasesReadOnly): nedeni; firma kipinde ve "Tümü"de null */
  readOnly?: string | null;
  /** Ayın kasası (src/lib/asilpos/kasa.ts monthKasa: "ModPOS", "AsilPOS", geçiş ayında "Kasa") */
  kasa?: MonthKasa["short"];
  /** Ayın satış kaynağı (src/lib/sales-source.ts): boş listenin metni ve düğmesi elle yüklenen ayda "yükle" der */
  salesSource: Pick<SalesSource, "kind" | "missing">;
  rows: Row[];
  totalDiff: number;
  totalVariance: number;
  /** En az bir malzemenin iki ayı da sayıldı: sayım sütunları çıkar */
  hasStock: boolean;
  /** En az bir satırda sapma hesaplandı (iki sayım + alım) */
  hasComparison: boolean;
  ingredients: IngredientOption[];
  fire: number;
}) {
  const dil = useDil();
  const soz = useMetin(tutarlilikMetin);
  const { num, tl } = useBicim();
  const derece = severityInfo(dil);
  const rehber = ratioGuide(dil);
  /** null = kapalı, "new" = yeni alım, Row = satırdaki alımı düzenle */
  const [dialog, setDialog] = useState<Row | "new" | null>(null);
  const [allParam, setAllParam] = useQueryState<string>("tum", "0");
  const [needParam, setNeedParam] = useQueryState<string>("eksik", "0");
  const [sevParam, setSev] = useQueryState<SevFilter>("fark", "all");
  const [sortParam, setSortParam] = useQueryState<string>("sirala", "");
  const [q, setQ] = useQueryText("ara");
  const sev: SevFilter = sevParam === "fark" || sevParam === "buyuk" ? sevParam : "all";
  const showAll = allParam === "1";
  const sort = parseSort(sortParam);
  const withPurchase = rows.filter((r) => r.purchased !== null);
  const needsPurchase = rows.filter((r) => r.stock === "needsPurchase");
  // Paraşüt'e bağlı ama bu ay faturası olmayanlar (alım satırı da, onay bekleyen faturası da yok): toplu "Alım yok (0)"
  const noInvoice = needsPurchase.filter((r) => r.linked && !r.held);
  const onlyNeeds = needParam === "1" && needsPurchase.length > 0;
  // Varsayılan: alımı girilen ya da iki ayı sayılan malzemeler; "Alımı girilmeyenler" yalnızca reçete kullanımı olanları da açar
  const { scope: baseScope, hidden: missing } = tableScope(rows, showAll);
  const scope = onlyNeeds ? needsPurchase : baseScope;
  const base = scope.filter((r) => matches(r.name, q));
  const isDiff = (r: Row) => {
    const s = severityOf(r);
    return s === "diff" || s === "big";
  };
  const isBig = (r: Row) => severityOf(r) === "big";
  const visible = sortRows(sev === "all" ? base : base.filter(sev === "buyuk" ? isBig : isDiff), sort);
  const paged = usePaged(visible, 25, `${sev}|${showAll}|${onlyNeeds}|${q}|${sortParam}`);
  const filtered = sev !== "all" || q.trim() !== "" || showAll || onlyNeeds;
  const visibleTotals = scopeTotals(visible);
  const visibleDiff = visibleTotals.diff;

  const clear = () => {
    setQ("");
    clearQuery(TABLE_KEYS);
  };
  const dirOf = (key: SortKey) => (sort?.key === key ? sort.dir : null);
  // İlk tıklama: ad A→Z, rakamlar büyükten küçüğe; ikinci tıklama yönü çevirir
  const toggleSort = (key: SortKey) => {
    const first: SortDir = key === "ad" ? "asc" : "desc";
    const dir = sort?.key === key ? (sort.dir === "asc" ? "desc" : "asc") : first;
    setSortParam(`${key}-${dir}`);
  };
  const sortOptions: SortKey[] = hasStock ? ["fark", "oran", "sapma", "ad"] : ["fark", "oran", "ad"];
  // Tablo ancak tüm sütunları sığınca çıkar (sayım sütunlarıyla daha geniş); daha dar ekranda kartlar, düzenle düğmesi
  // yana kayıp gizlenmez. Sınıflar tam yazılır ki Tailwind üretsin.
  const cardsOnly = hasStock ? "2xl:hidden" : "xl:hidden";
  const tableOnly = hasStock ? "max-2xl:hidden" : "max-xl:hidden";

  return (
    // Özet kartlarının dökümünden gelen bağlantı (?ara=…#malzeme-tablosu) tabloya kayar
    <Card id="malzeme-tablosu" className="scroll-mt-[calc(var(--mobile-top-h)+1.5rem)]">
      <CardHeader
        icon={<Scale />}
        title={soz.receteFatura(monthLabel)}
        description={
          readOnly
            ? soz.satilanlaraGoreHarcanmasiGereken(readOnly)
            : soz.satilanlaraGoreHarcanmasiGerekenMalzeme
        }
        meta={
          <>
            <span>{soz.malzemeAdedi(num(rows.length))}</span>
            <span aria-hidden="true">·</span>
            <span>{soz.alimGirilen(num(withPurchase.length))}</span>
          </>
        }
        actions={
          readOnly ? null : (
            <Button onClick={() => setDialog("new")}>
              <Plus size={16} />{soz.alimEkle}
            </Button>
          )
        }
      />

      {rows.length ? (
        <>
          <FilterBar active={filtered} onClear={clear} shown={visible.length} total={rows.length} unit={soz.malzemeBirimi(rows.length)} className="px-5 pb-3">
            <SearchField className="max-sm:basis-full sm:flex-1 sm:basis-56" value={q} onChange={setQ} placeholder={soz.malzemeAra} label={soz.malzemeAra} />
            <Segmented<SevFilter>
              label={soz.farkSuzgeci}
              value={sev}
              onChange={setSev}
              options={[
                { value: "all", label: soz.tumu, count: base.length },
                { value: "fark", label: derece.diff.label, count: base.filter(isDiff).length },
                { value: "buyuk", label: derece.big.label, count: base.filter(isBig).length },
              ]}
            />
            {needsPurchase.length ? (
              <FilterChip active={onlyNeeds} onToggle={() => setNeedParam(onlyNeeds ? "0" : "1")} count={needsPurchase.length}>
                {soz.alimGirilmeli}
              </FilterChip>
            ) : null}
            {missing && missing < rows.length && !onlyNeeds ? (
              <FilterChip active={showAll} onToggle={() => setAllParam(showAll ? "0" : "1")} count={missing}>
                {soz.alimiGirilmeyenler}
              </FilterChip>
            ) : null}
            {/* Kart görünümünde tablo başlığı yok: sıralama seçimle */}
            <Select
              value={sort ? `${sort.key}-${sort.dir}` : ""}
              onChange={(e) => setSortParam(e.target.value)}
              aria-label={soz.sirala}
              className={cn("w-auto", cardsOnly)}
            >
              <option value="">{soz.onemSirasi}</option>
              {sortOptions.map((k) => (
                <option key={k} value={`${k}-${k === "ad" ? "asc" : "desc"}`}>
                  {soz[SORT_LABEL[k]]}
                </option>
              ))}
            </Select>
          </FilterBar>
          <ul className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 pb-3 text-xs text-ink-mute" aria-label={soz.oranRenkleri}>
            {(["ok", "diff", "big"] as const).map((k) => (
              <li key={k} className="inline-flex items-center gap-1.5">
                <Badge tone={derece[k].tone} dot>
                  {derece[k].range}
                </Badge>
                <span>
                  {derece[k].hint}
                  {k === "ok" ? soz.birAltiEki : ""}
                  {k === "diff" ? soz.genelFireEki(num(fire * 100, 0)) : ""}
                </span>
              </li>
            ))}
            <li className="inline-flex">
              <InfoTip
                text={
                  <>
                    {rehber.below1} {rehber.bottles}
                    <span className="mt-1.5 block font-medium">{rehber.fastMovers}</span>
                  </>
                }
              />
            </li>
          </ul>
          {noInvoice.length ? (
            // Faturası olmayan bağlı malzemeler: alımı faturadan gelir, bu ay faturası yok; tek tek 0 yazmak yerine toplu
            <Notice
              tone="warn"
              live="polite"
              className="mx-5 mb-3"
              title={soz.malzemedeAlimGirilmeli(num(needsPurchase.length))}
              text={soz.parasuteBagli(noInvoice.length === needsPurchase.length ? soz.hepsi : soz.tanesi(num(noInvoice.length)))}
              action={<NoPurchaseButton month={month} rows={noInvoice} bulk />}
            />
          ) : null}
        </>
      ) : null}

      {/* Sayfa değişince buraya kaydırılır (Pagination): yeni sayfanın ilk malzemesi üst çubuğun hemen altında */}
      <div data-page-top>
        {visible.length ? (
          <>
            {/*
              Telefon ve tablet: her malzeme sıkı bir kart (tablo yana kaymadan okunur), genişledikçe iki sütun. Ad ve oran
              üstte, rakamlar iki kısa satırda, altta büyük "alınan" kutusu ve düzenle düğmesi (44 px).
            */}
            <ul className={cn("grid gap-2 px-3 pb-3 md:grid-cols-2", cardsOnly)}>
              {paged.slice.map((r) => (
                <li key={r.ingredientId} className="rounded-card bg-surface px-3 pt-2.5 pb-3 ring-1 ring-line sm:p-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm leading-5 font-semibold break-words text-ink">{r.name}</p>
                      {isUnreciped(r) ? (
                        <span className="mt-0.5 block">
                          <UnrecipedBadge row={r} />
                        </span>
                      ) : null}
                    </div>
                    <span className="shrink-0">
                      <RatioBadge row={r} />
                    </span>
                  </div>
                  {/* Etiket ve değer aynı satırda: kart kısa kalır, sayfada daha çok malzeme görünür */}
                  <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[13px] leading-5">
                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                      <dt className="text-xs text-ink-mute">{soz.receteyeGore}</dt>
                      <dd className="text-ink tabular">
                        {num(r.usage)} {birimAdi(r.unit, dil, num(r.usage))}
                        <UsageSplit row={r} kasa={kasa} />
                      </dd>
                    </div>
                    <div className="flex min-w-0 flex-wrap items-baseline justify-end gap-x-1.5 text-right">
                      <dt className="text-xs text-ink-mute">{soz.fark}</dt>
                      <dd className={cn("tabular", r.diffAmount !== null && r.diffAmount < 0 && "text-info", r.diffAmount !== null && r.diffAmount > 2000 && "font-semibold text-bad")}>
                        {r.diffAmount === null ? "–" : tl(r.diffAmount)}
                      </dd>
                    </div>
                    {hasStock ? (
                      <>
                        <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                          <dt className="text-xs text-ink-mute">{soz.gercekTuketim}</dt>
                          <dd className="text-ink tabular">
                            <ActualUsage row={r} month={month} compact />
                          </dd>
                        </div>
                        <div className="flex min-w-0 flex-wrap items-baseline justify-end gap-x-1.5 text-right">
                          <dt className="text-xs text-ink-mute">{soz.sapma}</dt>
                          <dd className={cn("tabular", r.varianceAmount !== null && r.varianceAmount > 0 && "font-semibold text-bad")}>
                            {r.varianceAmount === null ? "–" : tl(r.varianceAmount)}
                          </dd>
                        </div>
                        {r.opening !== null && r.closing !== null ? (
                          <div className="col-span-2">
                            <dt className="sr-only">{soz.sayim}</dt>
                            <dd className="text-xs text-ink-mute tabular">
                              {soz.sayimDegerleri(num(r.opening), num(r.closing), birimAdi(r.unit, dil, num(r.closing)))}
                            </dd>
                          </div>
                        ) : null}
                      </>
                    ) : null}
                  </dl>
                  <div className="mt-2 flex items-center gap-2">
                    <label htmlFor={`purchase-${r.ingredientId}`} className="shrink-0 text-xs text-ink-mute">
                      {soz.alinan}
                    </label>
                    <PurchaseCell
                      key={`${r.ingredientId}:${r.purchased ?? ""}`}
                      id={`purchase-${r.ingredientId}`}
                      month={month}
                      row={r}
                      className="h-11 w-auto min-w-0 flex-1"
                    />
                    <span className="w-9 shrink-0 text-xs text-ink-mute">{birimAdi(r.unit, dil)}</span>
                    {readOnly ? null : (
                      <IconButton label={soz.duzenleAlim(r.name)} onClick={() => setDialog(r)} className="size-11">
                        <Pencil size={16} />
                      </IconButton>
                    )}
                  </div>
                  {r.held && (r.stock !== "held" || !hasStock) ? (
                    <div className="mt-1.5">
                      <HeldNote row={r} compact />
                    </div>
                  ) : r.rejected && (r.stock !== "rejected" || !hasStock) ? (
                    <div className="mt-1.5">
                      <RejectedNote row={r} compact />
                    </div>
                  ) : null}
                  {r.note ? <p className="mt-1.5 line-clamp-2 text-xs leading-5 break-words text-ink-mute">{notYazisi(r.note, soz)}</p> : null}
                </li>
              ))}
            </ul>

            <TableWrap className={tableOnly}>
              <Table>
                <THead>
                  <tr>
                    <TH sticky>
                      <SortButton dir={dirOf("ad")} onClick={() => toggleSort("ad")}>
                        {soz.malzeme}
                      </SortButton>
                    </TH>
                    <TH numeric>
                      {soz.receteyeGore}
                      <InfoTip
                        text={soz.receteyeGoreKullanimHer(kasaCumlede(kasa, dil))}
                        className="ml-1"
                      />
                    </TH>
                    <TH numeric>
                      {soz.faturaylaAlinan}
                      <InfoTip text={soz.buAykiFaturalardakiMiktar} className="ml-1" />
                    </TH>
                    <TH numeric>
                      <SortButton numeric dir={dirOf("oran")} onClick={() => toggleSort("oran")}>
                        {soz.oran}
                      </SortButton>
                      <InfoTip text={soz.alinanReceteyeGoreKullanilanAlinan(rehber.below1)} className="ml-1" />
                    </TH>
                    <TH numeric>
                      <SortButton numeric dir={dirOf("fark")} onClick={() => toggleSort("fark")}>
                        {soz.farkTutari}
                      </SortButton>
                      <InfoTip
                        text={soz.alinanKullanilanBirimMaliyet}
                        className="ml-1"
                      />
                    </TH>
                    {hasStock ? (
                      <>
                        <TH numeric>
                          {soz.gercekTuketim}
                          <InfoTip text={soz.gecenAySayimiAlinan} className="ml-1" />
                        </TH>
                        <TH numeric>
                          <SortButton numeric dir={dirOf("sapma")} onClick={() => toggleSort("sapma")}>
                            {soz.sapmaTl}
                          </SortButton>
                          <InfoTip
                            text={soz.gercekTuketimReceteyeGoreKullanim}
                            className="ml-1"
                          />
                        </TH>
                      </>
                    ) : null}
                    <TH>{soz.yorumKaynakFaturalar}</TH>
                    <TH>
                      <span className="sr-only">{soz.eylemler}</span>
                    </TH>
                  </tr>
                </THead>
                <tbody>
                  {paged.slice.map((r) => (
                    <TR key={r.ingredientId}>
                      <TD sticky className="min-w-36 font-medium">
                        {r.name}
                        {isUnreciped(r) ? (
                          <span className="mt-0.5 block">
                            <UnrecipedBadge row={r} />
                          </span>
                        ) : null}
                      </TD>
                      <TD numeric>
                        {num(r.usage)} {birimAdi(r.unit, dil, num(r.usage))}
                        <UsageSplit row={r} kasa={kasa} />
                      </TD>
                      <TD numeric>
                        <div className="flex items-center justify-end gap-1.5">
                          {/* Kayıttan sonra (ya da pencereden eklenince) yeni değerle yeniden kurulur */}
                          <PurchaseCell key={`${r.ingredientId}:${r.purchased ?? ""}`} month={month} row={r} />
                          <span className="w-8 text-left text-xs text-ink-mute">{birimAdi(r.unit, dil)}</span>
                        </div>
                        {r.held && (r.stock !== "held" || !hasStock) ? (
                          <div className="mt-1 flex justify-end">
                            <HeldNote row={r} />
                          </div>
                        ) : r.rejected && (r.stock !== "rejected" || !hasStock) ? (
                          <div className="mt-1 flex justify-end">
                            <RejectedNote row={r} />
                          </div>
                        ) : null}
                      </TD>
                      <TD numeric>
                        <RatioBadge row={r} />
                      </TD>
                      <TD
                        numeric
                        className={cn(r.diffAmount !== null && r.diffAmount < 0 && "text-info", r.diffAmount !== null && r.diffAmount > 2000 && "font-semibold text-bad")}
                      >
                        {r.diffAmount === null ? "–" : tl(r.diffAmount)}
                      </TD>
                      {hasStock ? (
                        <>
                          <TD numeric>
                            <ActualUsage row={r} month={month} />
                            {r.opening !== null && r.closing !== null ? (
                              <span className="block text-xs text-ink-mute">
                                {soz.sayimDegerleriKucuk(num(r.opening), num(r.closing))}
                              </span>
                            ) : null}
                          </TD>
                          <TD numeric className={cn(r.varianceAmount !== null && r.varianceAmount > 0 && "font-semibold text-bad")}>
                            {r.varianceAmount === null ? "–" : tl(r.varianceAmount)}
                            {r.variance !== null ? (
                              <span className="block text-xs font-normal text-ink-mute">
                                {num(r.variance)} {birimAdi(r.unit, dil, num(r.variance))}
                              </span>
                            ) : null}
                            {r.recorded && r.unexplainedAmount !== null ? (
                              <span className="block text-xs font-normal text-ink-mute" title={soz.personelinKaydettigiZayiVe}>
                                {soz.kayitliZayi(num(r.recorded), birimAdi(r.unit, dil, num(r.recorded)), tl(r.unexplainedAmount))}
                              </span>
                            ) : null}
                          </TD>
                        </>
                      ) : null}
                      <TD className="max-w-72 min-w-44 text-xs text-ink-mute">
                        {/* Uzun yorum satırı uzatmasın: üç satır, tamamı ipucunda ve düzenleme penceresinde */}
                        {r.note ? (
                          <span className="line-clamp-3 break-words" title={notYazisi(r.note, soz)}>
                            {notYazisi(r.note, soz)}
                          </span>
                        ) : null}
                      </TD>
                      <TD>
                        <div className="flex justify-end">
                          {readOnly ? null : (
                            <IconButton label={soz.duzenleAlim(r.name)} onClick={() => setDialog(r)}>
                              <Pencil size={15} />
                            </IconButton>
                          )}
                        </div>
                      </TD>
                    </TR>
                  ))}
                </tbody>
                <tfoot>
                  <TFootRow className="bg-panel-deep/40">
                    <TD colSpan={4}>
                      {filtered ? (
                        <>
                          {soz.gosterilenFarki(num(visible.length))}
                          <span className="ml-2 font-normal text-ink-mute">{soz.tumuTutar(tl(totalDiff))}</span>
                        </>
                      ) : (
                        soz.toplamFarkAlinanReceteye
                      )}
                    </TD>
                    <TD numeric>{tl(filtered ? visibleDiff : totalDiff)}</TD>
                    {hasStock ? (
                      <>
                        <TD />
                        <TD numeric>{tl(filtered ? visibleTotals.variance : totalVariance)}</TD>
                      </>
                    ) : null}
                    <TD colSpan={2} />
                  </TFootRow>
                </tfoot>
              </Table>
            </TableWrap>
            {/* Kart görünümünde toplam (tablonun alt satırının karşılığı) */}
            <div className={cn("mx-3 mb-3 space-y-1.5 rounded-card bg-panel-deep/40 px-3.5 py-3 text-sm font-semibold", cardsOnly)}>
              <p className="flex items-baseline justify-between gap-3">
                <span className="min-w-0">{filtered ? soz.gosterilenFarki(num(visible.length)) : soz.toplamFark}</span>
                <span className="tabular">{tl(filtered ? visibleDiff : totalDiff)}</span>
              </p>
              {hasComparison ? (
                <p className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0">{filtered ? soz.gosterilenlerinSapmasi : soz.toplamSapma}</span>
                  <span className="tabular">{tl(filtered ? visibleTotals.variance : totalVariance)}</span>
                </p>
              ) : null}
            </div>
          </>
        ) : rows.length ? (
          <EmptyState
            icon={<SearchX />}
            title={soz.buSuzgeceUyanMalzeme}
            description={q.trim() ? soz.aramaBos(q.trim()) : soz.seciliFarkDerecesindeMalzeme}
            action={
              <Button variant="secondary" onClick={clear}>
                {soz.suzgeciTemizle}
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={<Scale />}
            title={soz.buAyKarsilastirilacakMalzeme}
            description={`${salesSource.kind === "modpos-rapor" ? soz.alimGirildigindeMalzemelerBurada : soz.satisVerisiGeldigindeYa} ${salesSource.missing}.`}
            action={
              <>
                <ButtonLink href={`/panel/satislar?ay=${month}`} variant="secondary">
                  {soz.satislaraGit}
                </ButtonLink>
                {readOnly ? null : (
                  <Button onClick={() => setDialog("new")}>
                    <Plus size={16} />{soz.alimEkle}
                  </Button>
                )}
              </>
            }
          />
        )}

        {visible.length ? <Pagination page={paged.page} pageCount={paged.pageCount} onChange={paged.setPage} total={paged.total} unit={soz.malzemeBirimi(paged.total)} className="border-t border-line" /> : null}
      </div>

      {hasStock && !hasComparison ? (
        <CardFooter className="justify-start gap-2 text-xs">
          <Info size={14} className="shrink-0 text-ink-quiet" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            {soz.ikiSayimVar}
            {needsPurchase.length && !onlyNeeds ? (
              <button
                type="button"
                onClick={() => setNeedParam("1")}
                className="-my-3.5 ml-1 inline-block cursor-pointer py-3.5 font-medium text-ink-soft underline underline-offset-2 hover:text-ink"
              >
                {soz.alimiEksikMalzemeyiGoster(num(needsPurchase.length))}
              </button>
            ) : null}
          </span>
        </CardFooter>
      ) : null}

      {!hasStock ? (
        <CardFooter className="justify-start gap-2 text-xs">
          <Info size={14} className="shrink-0 text-ink-quiet" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            {soz.ipucuSayim}
            <Link href={`/panel/sayim?ay=${month}`} className="-my-3.5 inline-block py-3.5 font-medium text-ink-soft underline underline-offset-2 hover:text-ink">
              {soz.sayimaGit}
            </Link>
          </span>
        </CardFooter>
      ) : null}

      {dialog && !readOnly ? <PurchaseDialog month={month} ingredients={ingredients} rows={rows} row={dialog === "new" ? null : dialog} onClose={() => setDialog(null)} /> : null}
    </Card>
  );
}

/** Eşitlemenin ve "Alım yok (0)"ın işaret notu kişinin dilinde okunur; kişinin yazdığı not olduğu gibi. Kayıt değişmez */
const notYazisi = (n: string, soz: ReturnType<typeof tutarlilikMetin>) => (n === MANAGED_QTY_NOTE ? soz.parasutNotu : n === NO_PURCHASE_NOTE ? soz.alimYokNotu : n);

/**
 * Paraşüt eşitlemesinin işaret notu kutuya gelmez: dialogdan kaydedilen satır elle düzeltilmiş sayılır, eşitleme üzerine
 * yazmaz (docs/PARASUT.md §5). Silinen satırı geri alma ise notu olduğu gibi geri yazar (satır yine eşitlemeye ait olur).
 */
const editableNote = (n: string | null | undefined) => (n && n !== MANAGED_QTY_NOTE && n !== NO_PURCHASE_NOTE ? n : "");

function PurchaseDialog({
  month,
  ingredients,
  rows,
  row,
  onClose,
}: {
  month: string;
  ingredients: IngredientOption[];
  rows: Row[];
  row: Row | null;
  onClose: () => void;
}) {
  const dil = useDil();
  const soz = useMetin(tutarlilikMetin);
  const { monthLabel, num } = useBicim();
  // Satırdan açılan malzeme elle fiyatlı listede yoksa da seçilebilsin
  const options =
    row && !ingredients.some((i) => i.id === row.ingredientId) ? [{ id: row.ingredientId, name: row.name, unit: row.unit }, ...ingredients] : ingredients;
  const byId = new Map(rows.map((r) => [r.ingredientId, r]));
  const initialId = row?.ingredientId ?? options[0]?.id ?? 0;
  const [id, setId] = useState<number>(initialId);
  const existing = byId.get(id) ?? null;
  const [qty, setQty] = useState(row ? alinanYazisi(row.purchased, row.unit, dil) : "");
  const [note, setNote] = useState(editableNote(row ? row.note : existing?.purchased != null ? existing.note : null));
  /** Yeni alımda, bu ay zaten girilmiş miktarın üstüne eklensin mi (faturalar parça parça gelir) */
  const [addToExisting, setAddToExisting] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const unit = options.find((i) => i.id === id)?.unit ?? "";
  useYazimDili(dil, (yazildigi) => setQty(alinanCevir(qty, row?.purchased ?? null, unit, yazildigi, dil)));
  const parsed = alinanOku(qty, unit, dil);
  const qtyError = alinanHatasi(qty, unit, dil, soz.gecerliBirMiktarGirin);
  const qtyInvalid = qtyError !== null;
  const okunan = okunanMiktar(qty, unit, dil);
  const already = !row && existing?.purchased != null ? existing.purchased : null;
  const finalQty = parsed === null ? null : already !== null && addToExisting ? already + parsed : parsed;
  const usage = existing?.usage ?? null;
  const ratio = finalQty !== null && usage ? finalQty / usage : null;
  /** Bu ayki miktar Paraşüt eşitlemesinden: kaydedince elle girilmiş sayılır */
  const current = row ?? existing;
  const managed = current?.purchased != null && current.note === MANAGED_QTY_NOTE;
  /** "Alım yok (0)" ile yazılmış: kaydedince elle girilmiş sayılır, sonradan gelen fatura üzerine yazmaz */
  const noPurchase = current?.purchased != null && current.note === NO_PURCHASE_NOTE;

  const pick = (next: number) => {
    setId(next);
    // Seçilen malzemenin bu ayki yorumu silinmesin diye kutuya gelir
    const r = byId.get(next);
    setNote(r && r.purchased !== null ? editableNote(r.note) : "");
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (finalQty === null || qtyInvalid) return toast.error(soz.miktarGirin, { description: soz.yalnizcaSayi }); // uyari-kodsuz: form
    setBusy(true);
    const res = await tryAction(() => setPurchaseQty(month, id, finalQty, note));
    setBusy(false);
    if (!res) return;
    if (!res.ok) return toast.error(res.error);
    const name = options.find((i) => i.id === id)?.name ?? "";
    toast.success(`${name}: ${miktarBirimi(num(finalQty, 2), unit, dil)} ${row || already !== null ? soz.kaydedildiEki : soz.eklendiEki}`);
    onClose();
  }

  const removeButton =
    row && row.purchased !== null ? (
      <Button variant="ghost" className="text-bad hover:bg-bad-soft hover:text-bad" disabled={busy} onClick={() => setConfirmDelete(true)}>
        <Trash2 size={16} />{soz.alimiSilDugmesi}
      </Button>
    ) : null;

  async function remove() {
    if (!row) return;
    setBusy(true);
    const res = await tryAction(() => setPurchaseQty(month, row.ingredientId, null));
    setBusy(false);
    if (!res) return;
    setConfirmDelete(false);
    if (!res.ok) return toast.error(res.error);
    const prev = { qty: row.purchased, note: row.note };
    toast.success(soz.alimSilindi(row.name), {
      action:
        prev.qty === null
          ? undefined
          : {
              label: soz.geriAl,
              onClick: () =>
                void tryAction(() => setPurchaseQty(month, row.ingredientId, prev.qty, prev.note)).then((r) =>
                  r && (r.ok ? toast.success(soz.alimGeriAlindi(row.name)) : toast.error(r.error)),
                ),
            },
    });
    onClose();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={row ? soz.alinanMiktar(row.name) : soz.alinanMiktarEkle}
      description={soz.faturalardakiToplamMiktariMalzemenin}
      footerStart={removeButton}
      footerStartOnPhone="body"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {soz.vazgec}
          </Button>
          <Button type="submit" form="purchase-form" disabled={busy || !options.length || finalQty === null || qtyInvalid}>
            {busy ? soz.kaydediliyor : soz.kaydet}
          </Button>
        </>
      }
    >
      <form id="purchase-form" onSubmit={submit} className="space-y-3 pb-2">
        <Field label={soz.malzeme} htmlFor="ap-i" hint={!row && !options.length ? soz.elleFiyatliAktifMalzeme : undefined}>
          <Select id="ap-i" value={id} disabled={!!row} onChange={(e) => pick(Number(e.target.value))} data-autofocus={!row ? true : undefined}>
            {options.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
                {byId.get(i.id)?.purchased != null ? soz.girildiEki : ""}
              </option>
            ))}
          </Select>
        </Field>
        {already !== null ? (
          <div className="rounded-xl bg-ink/[0.04] px-3 py-2.5 text-[13px] text-ink-soft">
            {soz.buAyZaten}<span className="font-semibold text-ink tabular">{num(already, 2)} {birimAdi(unit, dil, num(already, 2))}</span>{soz.girilmis}
            <Checkbox
              label={soz.yeniMiktariBununUstune}
              className="mt-1.5 flex min-h-9"
              checked={addToExisting}
              onChange={(e) => setAddToExisting(e.target.checked)}
            />
          </div>
        ) : null}
        <Field
          label={soz.miktarBirimli(birimAdi(unit, dil))}
          htmlFor="ap-q"
          error={qtyError ?? undefined}
          hint={
            finalQty !== null ? (
              <span className="tabular">
                {okunan}
                {okunan && ((already !== null && addToExisting) || usage) ? " · " : null}
                {already !== null && addToExisting ? soz.kaydedilecek(num(finalQty, 2), birimAdi(unit, dil, num(finalQty, 2))) : null}
                {already !== null && addToExisting && usage ? " · " : null}
                {usage ? soz.receteyeGoreKullanimOran(num(usage), birimAdi(unit, dil, num(usage)), ratio !== null ? soz.oranEki(num(ratio, 2)) : "") : null}
              </span>
            ) : usage ? (
              <span className="tabular">
                {soz.receteyeGoreKullanim(num(usage), birimAdi(unit, dil, num(usage)))}
              </span>
            ) : undefined
          }
        >
          <NumberInput
            id="ap-q"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            className="cell-input pointer-coarse:h-12 pointer-coarse:text-lg"
            aria-invalid={qtyInvalid || undefined}
            placeholder="0"
            enterKeyHint="next"
            data-autofocus={row ? true : undefined}
          />
        </Field>
        <Field
          label={soz.kaynakFaturalarYorum}
          htmlFor="ap-n"
          hint={
            managed
              ? soz.buAykiMiktarParasut
              : noPurchase
                ? soz.buAyAlimYok
                : soz.istegeBagliHangiFaturalardan
          }
        >
          {/* Uzun fatura notu tek satırda kesiliyordu: çok satırlı kutu, yazdıkça uzar. Not tek satırlık metin: Enter kaydeder */}
          <Textarea
            id="ap-n"
            value={note}
            onChange={(e) => setNote(e.target.value.replace(/\s*\n\s*/g, " "))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            enterKeyHint="done"
            rows={2}
            maxLength={300}
            placeholder={soz.notOrnegi}
            className="min-h-9 field-sizing-content pointer-coarse:min-h-11"
          />
        </Field>
      </form>
      {row ? (
        <ConfirmDialog
          open={confirmDelete}
          onClose={() => setConfirmDelete(false)}
          onConfirm={remove}
          pending={busy}
          title={soz.alimSilinsinMi(row.name)}
          description={soz.aySilAciklama(monthLabel(month), row.note ? soz.veYorumu : "")}
          confirmLabel={soz.alimiSil}
        />
      ) : null}
    </Dialog>
  );
}

// ---------------------------------------------------------------- Bulgular (AkmanOS todo-list görünümü)

type FindingItem = { id: number; section: string; title: string; detail: string | null; resolved: boolean; createdAt: string };
type FindingView = "acik" | "cozulen" | "tumu";
const FINDING_KEYS = ["bulgu", "bolum", "durum"];

/** AkmanOS todo-list durum ikonu: kesik çizgili halka, çözülünce dolar ve onay işareti çizilir */
function FindingStatusIcon({ done }: { done: boolean }) {
  const reduce = useCalmMotion() ?? false;
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={cn("size-5 shrink-0 overflow-visible transition-colors", done ? "text-good" : "text-ink-quiet group-hover/toggle:text-ink-mute")}
    >
      <motion.circle
        cx="12"
        cy="12"
        r="9"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray={done ? undefined : "2 3"}
        strokeLinecap="round"
        initial={false}
        animate={{ fillOpacity: done ? 0.14 : 0 }}
        transition={reduce ? { duration: 0 } : { duration: 0.18, ease: EASE_OUT }}
      />
      <motion.path
        d="M7.5 12.25 10.5 15.25 16.75 8.75"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={false}
        animate={{ pathLength: done ? 1 : 0, opacity: done ? 1 : 0 }}
        transition={reduce ? { duration: 0 } : { duration: 0.24, ease: EASE_OUT }}
      />
    </svg>
  );
}

export function Findings({ items, scopeBadge = null }: { items: FindingItem[]; /** Şube seçiliyken "Firma geneli" (bulgunun şubesi yok) */ scopeBadge?: string | null }) {
  const reduce = useCalmMotion() ?? false;
  const soz = useMetin(tutarlilikMetin);
  const { num, tarih } = useBicim();
  const [viewParam, setView] = useQueryState<FindingView>("durum", "acik");
  const [sectionParam, setSection] = useQueryState<string>("bolum", "");
  const [q, setQ] = useQueryText("bulgu");
  const [editing, setEditing] = useState<FindingItem | "new" | null>(null);
  // Eylem atarsa (ağ kesildi, panel güncellendi; E-51) madde eski yerine döner ve bildirim çıkar
  const [, startTransition] = useActionTransition();
  // İşaretleme anında görünsün; sunucu yenilenince gerçek değer gelir, hata olursa geri döner
  const [list, setOptimistic] = useOptimistic(items, (state, change: { id: number; resolved: boolean }) =>
    state.map((i) => (i.id === change.id ? { ...i, resolved: change.resolved } : i)),
  );
  const view: FindingView = viewParam === "cozulen" || viewParam === "tumu" ? viewParam : "acik";
  const allSections = [...new Set(list.map((i) => i.section))];
  const section = allSections.includes(sectionParam) ? sectionParam : "";
  const inView = (i: FindingItem) => view === "tumu" || (view === "cozulen" ? i.resolved : !i.resolved);
  const searched = list.filter((i) => matches(`${i.title} ${i.detail ?? ""} ${bolumYazisi(i.section, soz)}`, q));
  const visible = searched.filter((i) => inView(i) && (!section || i.section === section));
  const sections = [...new Set(visible.map((i) => i.section))];
  const resolvedCount = list.filter((i) => i.resolved).length;
  const openCount = list.length - resolvedCount;
  const share = list.length ? resolvedCount / list.length : 0;
  const filtered = view !== "acik" || section !== "" || q.trim() !== "";

  const clear = () => {
    setQ("");
    clearQuery(FINDING_KEYS);
  };

  const toggle = (item: FindingItem, resolved: boolean) =>
    startTransition(async () => {
      setOptimistic({ id: item.id, resolved });
      const res = await setFindingResolved(item.id, resolved);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      // Madde bu görünümden kaybolacaksa geri alma imkânı
      const leaves = (resolved && view === "acik") || (!resolved && view === "cozulen");
      const text = resolved ? soz.bulguCozuldu(item.title) : soz.bulguAcildi(item.title);
      if (leaves) toast.success(text, { action: { label: soz.geriAl, onClick: () => toggle(item, !resolved) } });
    });

  return (
    <Card>
      <CardHeader
        icon={<ListChecks />}
        title={
          scopeBadge ? (
            <span className="inline-flex flex-wrap items-center gap-2">
              {soz.bulgularBosluklu}<Badge tone="gray">{scopeBadge}</Badge>
            </span>
          ) : (
            soz.bulgular
          )
        }
        description={soz.recetedeOlmayanAlimlarFiyat}
        meta={
          <>
            <span>{soz.acikSayisi(num(openCount))}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-baseline gap-1">
              {soz.cozulenBosluklu}
              <span className={cn("inline-flex items-baseline font-medium", list.length && resolvedCount === list.length ? "text-good" : "text-ink")}>
                <CountRoll value={resolvedCount} />
                <span className="text-ink-mute">&nbsp;/ {num(list.length)}</span>
              </span>
            </span>
          </>
        }
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus size={16} />{soz.bulguEkleDugmesi}
          </Button>
        }
      />
      {list.length ? (
        <div className="px-5 pb-4">
          <div
            className="h-1.5 overflow-hidden rounded-full bg-panel-deep"
            role="progressbar"
            aria-label={soz.cozulenBulgular}
            aria-valuemin={0}
            aria-valuemax={list.length}
            aria-valuenow={resolvedCount}
          >
            <motion.div
              className={cn("h-full rounded-full", share === 1 ? "bg-good" : "bg-ink")}
              initial={reduce ? false : { width: 0, opacity: 0.6 }}
              animate={{ width: `${share * 100}%`, opacity: 1 }}
              transition={reduce ? { duration: 0 } : { ...SPRING_SWAP, delay: 0.2 }}
            />
          </div>
        </div>
      ) : null}
      {list.length ? (
        <FilterBar active={filtered} onClear={clear} shown={visible.length} total={list.length} unit={soz.bulguBirimi(list.length)} className="px-5 pb-4">
          <SearchField className="max-sm:basis-full sm:flex-1 sm:basis-56" value={q} onChange={setQ} placeholder={soz.bulgulardaAra} label={soz.bulgulardaAra} shortcut={false} />
          <Segmented<FindingView>
            label={soz.bulguDurumu}
            value={view}
            onChange={setView}
            options={[
              { value: "acik", label: soz.acik, count: searched.filter((i) => !i.resolved).length },
              { value: "cozulen", label: soz.cozulen, count: searched.filter((i) => i.resolved).length },
              { value: "tumu", label: soz.tumu, count: searched.length },
            ]}
          />
          {allSections.length > 1 ? (
            <div role="group" aria-label={soz.bolum} className="-mx-5 flex min-w-0 gap-1.5 overflow-x-auto px-5 [scrollbar-width:none] max-sm:basis-[calc(100%+2.5rem)] sm:contents">
              {allSections.map((s) => (
                <FilterChip
                  key={s}
                  active={section === s}
                  onToggle={() => setSection(section === s ? "" : s)}
                  count={searched.filter((i) => i.section === s && inView(i)).length}
                >
                  {bolumYazisi(s, soz)}
                </FilterChip>
              ))}
            </div>
          ) : null}
        </FilterBar>
      ) : null}
      {/* Süzgeç değişince liste yeniden kurulur: çıkan maddeler yenilerin üstünde solmasın (yalnızca işaretleme hareketlenir) */}
      <CardContent key={`${view}|${section}|${q.trim()}`} className="space-y-5">
        {sections.map((sec) => {
          const secList = visible.filter((i) => i.section === sec);
          return (
            <div key={sec}>
              <p className="mb-2 text-[13px] font-semibold text-ink-soft">
                {bolumYazisi(sec, soz)} <span className="font-normal text-ink-mute tabular">· {num(secList.length)}</span>
              </p>
              {/* Telefonda çerçevesiz (kartın içinde ikinci kutu metni ~185 px'e daraltırdı); satırların üzerine gelme boşluğu kalır */}
              <ul className="flex flex-col rounded-card bg-surface p-1.5 ring-1 ring-line max-sm:-mx-1.5 max-sm:bg-transparent max-sm:ring-0">
                <AnimatePresence initial={false} mode="popLayout">
                  {secList.map((i) => (
                    <motion.li
                      layout="position"
                      key={i.id}
                      initial={reduce ? { opacity: 1 } : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reduce ? { opacity: 0 } : { opacity: 0, y: -3 }}
                      transition={reduce ? { duration: 0 } : { opacity: { duration: 0.18, ease: EASE_OUT }, y: SPRING_LAYOUT, layout: SPRING_LAYOUT }}
                      className="flex items-start gap-1 rounded-xl py-0.5 pr-1 transition-colors hover:bg-panel/70"
                    >
                      <button
                        type="button"
                        onClick={() => toggle(i, !i.resolved)}
                        className="group/toggle flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full pointer-coarse:size-11"
                        aria-label={`${i.title}: ${i.resolved ? soz.yenidenAcKucuk : soz.cozulduIsaretleKucuk}`}
                        title={i.resolved ? soz.yenidenAc : soz.cozulduIsaretle}
                      >
                        <FindingStatusIcon done={i.resolved} />
                      </button>
                      <button type="button" className="min-w-0 flex-1 cursor-pointer rounded-lg py-2 text-left" onClick={() => setEditing(i)}>
                        <span
                          className={cn("block text-sm font-medium break-words transition-colors", i.resolved ? "text-ink-mute line-through decoration-ink-quiet" : "text-ink")}
                        >
                          {i.title}
                        </span>
                        {i.detail ? (
                          <span className={cn("mt-0.5 block text-[13px] leading-5 break-words whitespace-pre-line text-ink-mute", i.resolved && "opacity-70")}>
                            {i.detail}
                          </span>
                        ) : null}
                        <span className="mt-1 block text-xs text-ink-mute tabular">
                          {tarih(dayTR(i.createdAt))}
                          {i.resolved ? soz.cozulduEki : ""}
                        </span>
                      </button>
                      <IconButton label={soz.duzenle(i.title)} className="mt-1" onClick={() => setEditing(i)}>
                        <Pencil size={15} />
                      </IconButton>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            </div>
          );
        })}
        {!visible.length ? (
          filtered && list.length ? (
            <EmptyState
              icon={<SearchX />}
              title={view === "acik" && !q.trim() && !section ? soz.acikBulguYok : soz.buSuzgeceUyanBulgu}
              description={
                view === "acik" && !q.trim() && !section
                  ? soz.cozulmusGizli(num(resolvedCount))
                  : soz.aramayiBolumuYaDa
              }
              action={
                <Button variant="secondary" onClick={clear}>
                  {soz.suzgeciTemizle}
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={<ListChecks />}
              title={list.length ? soz.acikBulguYok : soz.henuzBulguYok}
              description={
                list.length
                  ? soz.cozulmusGizliEkle(num(resolvedCount))
                  : soz.faturadaFiyattaYaDa
              }
              action={
                <>
                  {resolvedCount ? (
                    <Button variant="secondary" onClick={() => setView("cozulen")}>
                      {soz.cozulenleriGoster}
                    </Button>
                  ) : null}
                  <Button onClick={() => setEditing("new")}>
                    <Plus size={16} />{soz.bulguEkleDugmesi}
                  </Button>
                </>
              }
            />
          )
        ) : null}
      </CardContent>
      {editing ? (
        <FindingDialog
          item={editing === "new" ? null : editing}
          sections={allSections}
          defaultSection={section || undefined}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </Card>
  );
}

/** Dokunmatik ekran mı (pencere yalnızca istemcide, bir dokunuşla açıldığı için çizimde okunabilir) */
const coarsePointer = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

function FindingDialog({
  item,
  sections,
  defaultSection,
  onClose,
}: {
  item: FindingItem | null;
  sections: string[];
  /** Süzgeçte bir bölüm seçiliyse yeni bulgu oraya açılır */
  defaultSection?: string;
  onClose: () => void;
}) {
  const soz = useMetin(tutarlilikMetin);
  const { tarih } = useBicim();
  const [kayitliBolum, setKayitliBolum] = useState(item?.section ?? yeniBulguBolumu(defaultSection, sections));
  /** Kutuya elle yazılan ad; dokunulmadıysa null (kutu kayıttaki bölümü okuyanın dilinde gösterir) */
  const [yazilanBolum, setYazilanBolum] = useState<string | null>(null);
  const section = yazilanBolum === null ? kayitliBolum : bolumKaydi(yazilanBolum, soz);
  const [title, setTitle] = useState(item?.title ?? "");
  const [detail, setDetail] = useState(item?.detail ?? "");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const canSave = title.trim() !== "" && section.trim() !== "";
  // Yeni bulgunun anahtarı (pencere başına): aynı anahtarla ikinci istek sunucuda ikinci bulgu açmaz (denetim UI-03)
  const [clientKey] = useState(() => crypto.randomUUID());
  // Kayıt sürerken Ctrl+Enter'a ikinci basış (ya da tuş tekrarı): `busy` bir sonraki çizimde gelir, bayrak hemen
  const saving = useRef(false);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (saving.current) return;
    if (!canSave) return toast.error(title.trim() ? soz.bolumAdiniYazin : soz.baslikYazin); // uyari-kodsuz: form
    saving.current = true;
    setBusy(true);
    const res = await tryAction(() => saveFinding({ id: item?.id ?? null, section, title, detail, clientKey: item ? null : clientKey }), { maybeSaved: !item });
    saving.current = false;
    setBusy(false);
    if (!res) return;
    if (!res.ok) return toast.error(res.error);
    toast.success(item ? soz.bulguKaydedildi : soz.bulguEklendi(title.trim()));
    onClose();
  }

  const deleteButton = item ? (
    <Button variant="ghost" className="text-bad hover:bg-bad-soft hover:text-bad" disabled={busy} onClick={() => setConfirmDelete(true)}>
      <Trash2 size={16} />{soz.silDugmesi}
    </Button>
  ) : null;

  async function remove() {
    if (!item) return;
    setBusy(true);
    const res = await tryAction(() => deleteFinding(item.id));
    setBusy(false);
    if (!res) return;
    setConfirmDelete(false);
    if (!res.ok) return toast.error(res.error);
    toast.success(soz.bulguSilindi(item.title));
    onClose();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={item ? soz.bulguyuDuzenle : soz.bulguEkle}
      description={item ? soz.eklendigiTarih(tarih(dayTR(item.createdAt)), item.resolved ? soz.cozulduEki : "") : soz.kontrolEdilecekYaDa}
      footerStart={deleteButton}
      footerStartOnPhone="body"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {soz.vazgec}
          </Button>
          <Button type="submit" form="finding-form" disabled={busy || !canSave}>
            {busy ? soz.kaydediliyor : item ? soz.kaydet : soz.ekle}
          </Button>
        </>
      }
    >
      <form id="finding-form" onSubmit={submit} className="space-y-3 pb-2">
        <Field label={soz.bolum} htmlFor="fd-s" hint={soz.benzerBulgularAyniBolumde}>
          <Input id="fd-s" list="finding-sections" value={yazilanBolum ?? bolumYazisi(kayitliBolum, soz)} onChange={(e) => setYazilanBolum(e.target.value)} maxLength={80} />
          <datalist id="finding-sections">
            {sections.map((s) => (
              <option key={s} value={bolumYazisi(s, soz)} />
            ))}
          </datalist>
          {sections.length > 1 ? (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {sections.map((s) => (
                <FilterChip
                  key={s}
                  active={section === s}
                  onToggle={() => {
                    setKayitliBolum(s);
                    setYazilanBolum(null);
                  }}
                  className="h-8 text-xs"
                >
                  {bolumYazisi(s, soz)}
                </FilterChip>
              ))}
            </div>
          ) : null}
        </Field>
        <Field label={soz.bulguBasligi} htmlFor="fd-t">
          <Input
            id="fd-t"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            placeholder={soz.orLiciSurubuRecetede}
            // Dokunmatik ekranda düzenlerken klavye kendiliğinden açılmasın; yeni bulguda ve masaüstünde başlığa odaklanılır
            data-autofocus={!item || !coarsePointer() ? true : undefined}
          />
        </Field>
        <Field
          label={soz.ayrinti}
          htmlFor="fd-d"
          hint={
            <>
              {soz.istegeBagli}<span className="max-sm:hidden">{soz.klavyeyleKaydet}</span>
            </>
          }
        >
          <Textarea
            id="fd-d"
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void submit();
              }
            }}
            rows={3}
            maxLength={2000}
          />
        </Field>
      </form>
      {item ? (
        <ConfirmDialog
          open={confirmDelete}
          onClose={() => setConfirmDelete(false)}
          onConfirm={remove}
          pending={busy}
          title={soz.bulguSilinsinMi}
          description={soz.bulguSilAciklama(item.title)}
          confirmLabel={soz.bulguyuSil}
        />
      ) : null}
    </Dialog>
  );
}
