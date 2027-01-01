"use client";

import { AlarmClock, BellRing, CalendarClock, CalendarDays, CalendarRange, ChevronDown, ClockArrowUp, List, Pencil, Plus, Trash2, Wallet, X, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useMemo, useOptimistic, useRef, useState } from "react";
import { toast } from "sonner";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { PageHeader } from "@/components/panel/page-header";
import { SectionTabs } from "@/components/panel/section-tabs";
import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { fold, useQueryState } from "@/components/ui/filters";
import { Fab } from "@/components/ui/fab";
import { EmptyState } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { Segmented } from "@/components/ui/segmented";
import type { ReminderDrift } from "@/lib/cash-plan";
import { odemelerOrtakMetin } from "@/lib/odemeler-ortak-metin";
import type { RecentPaid } from "@/lib/recent-paid";
import {
  inSummaryRange,
  laterReminderItems,
  longDateTR,
  parseSummaryRange,
  postponeDate,
  postponePlan,
  summarize,
  TIMELINE_GROUPS,
  timelineGroup,
  UPCOMING_HORIZON_DAYS,
  type SummaryRange,
  type TimelineGroup,
  type UpcomingItem,
} from "@/lib/reminders";
import { unreachable } from "@/lib/unreachable";
import { cn } from "@/lib/utils";
import { applySupplierCredit, dismissLinkCandidate } from "@/server/actions/cari";
import { deleteReminder, setReminderActive } from "@/server/actions/reminders";
import type { NotifySettings } from "@/server/notify/settings";
import type { SubeTipi } from "@/lib/sube-tipi";
import type { SirketTipi } from "@/lib/vergi/sirket";

import { AllReminders, oneOf } from "./all-reminders";
import { calendarEntries } from "./calendar-entries";
import { CalendarView, ForecastRow } from "./calendar-view";
import { useFabBlocked } from "./fab-clear";
import { NotificationsSection, type EmailStatus, type LogRow, type Recipient, type SinirliBildirim } from "./notifications-section";
import { odemelerMetin } from "./odemeler-metin";
import { PaymentListShare, type PaymentListProps } from "./payment-list-sheet";
import { itemKey, PaymentCard, sourceOf, usePaymentActions, type MenuAction } from "./payment-ui";
import { RecentPaidList } from "./recent-paid";
import { DueDateSheet, isPresetKey, PaymentBranchesContext, ReminderSheet, type FixedRow, type PaymentBranches, type Reminder } from "./reminder-sheet";
import { Sheet } from "./sheet";
import { WeeklyRow, type WeeklyPanel } from "./weekly-row";

/** Adresteki süzgeç değerleri (?kaynak=fatura&aralik=gecikmis&gorunum=takvim&ay=2026-11; faturasız borç: ?kaynak=cari) */
type Source = "tumu" | "hatirlatici" | "fatura" | "cari";
const SOURCES = ["tumu", "hatirlatici", "fatura", "cari"] as const;
const SOURCE_OF: Record<Exclude<Source, "tumu">, UpcomingItem["source"]> = { hatirlatici: "reminder", fatura: "invoice", cari: "cari" };

/** Hatırlatıcının çapa tarihi (tekrar rozeti); fatura ve faturasız borçta yok */
function anchorOf(item: UpcomingItem, byId: ReadonlyMap<number, { anchorDate: string }>): string | null {
  switch (item.source) {
    case "reminder":
      return byId.get(item.sourceId)?.anchorDate ?? null;
    case "invoice":
    case "cari":
      return null;
    default:
      return unreachable(item.source);
  }
}

/** Kaynak başına kalem sayısı (süzgeç sekmeleri) */
function countBySource(items: readonly UpcomingItem[]): Record<UpcomingItem["source"], number> {
  const out: Record<UpcomingItem["source"], number> = { reminder: 0, invoice: 0, cari: 0 };
  for (const i of items) out[i.source]++;
  return out;
}
type View = "liste" | "takvim";
const VIEWS = ["liste", "takvim"] as const;

const TILES = (soz: typeof odemelerMetin.tr): { key: SummaryRange; label: string; icon: LucideIcon; empty: string }[] => [
  { key: "gecikmis", label: soz.gecikmis, icon: BellRing, empty: soz.gecikenYok },
  { key: "hafta", label: soz.buHafta, icon: AlarmClock, empty: soz.buHaftaOdemeYok },
  { key: "ay", label: soz.buAy, icon: CalendarRange, empty: soz.buAyOdemeYok },
  { key: "45gun", label: soz.gunIcinde(UPCOMING_HORIZON_DAYS), icon: Wallet, empty: soz.gunIcindeYok(UPCOMING_HORIZON_DAYS) },
];
const RANGE_LABEL = (soz: typeof odemelerMetin.tr): Record<SummaryRange, string> => ({ gecikmis: soz.gecikmis, hafta: soz.buHafta, ay: soz.buAy, "45gun": soz.gunIcinde(UPCOMING_HORIZON_DAYS) });
/** Ödeme listesinin süzgeç satırında kaynak (Tümü yazılmaz) */
const SOURCE_LABEL = (soz: typeof odemelerMetin.tr): Record<Exclude<Source, "tumu">, string> => ({ hatirlatici: soz.hatirlatici, fatura: soz.fatura, cari: soz.faturasizBorc });

const GROUP_DOT: Record<TimelineGroup, string> = { overdue: "bg-bad", today: "bg-brass-500", week: "bg-brass-300", month: "bg-ink-quiet", later: "bg-ink-quiet/50" };

const NO_ITEMS: UpcomingItem[] = [];

const EMPTY_TITLE = (soz: typeof odemelerMetin.tr): Record<Source, string> => ({
  tumu: soz.yaklasanOdemeYok,
  hatirlatici: soz.yaklasanHatirlaticiYok,
  fatura: soz.yaklasanFaturaOdemesiYok,
  cari: soz.yaklasanFaturasizBorcYok,
});
const NO_RECENT: RecentPaid[] = [];
const NO_DRIFTS: (ReminderDrift & { text: string })[] = [];

type ItemHide = { key: string } | { reminderId: number };
type ReminderPatch = { type: "active"; id: number; active: boolean } | { type: "remove"; id: number };

/** Ödemeler: şube seçenekleri bağlamla pencerelere ve listeye iner (docs/SUBE.md › Ödemeler) */
export function RemindersClient({ branches, ...props }: Parameters<typeof RemindersView>[0] & { branches: PaymentBranches }) {
  return (
    <PaymentBranchesContext.Provider value={branches}>
      <RemindersView {...props} />
    </PaymentBranchesContext.Provider>
  );
}

function RemindersView({
  today,
  items,
  laterInvoices = NO_ITEMS,
  covered = NO_ITEMS,
  reminders,
  recipients,
  log,
  fixedExpenses,
  email,
  settings,
  invoiceSource,
  recentPaid = NO_RECENT,
  weekly = null,
  drifts = NO_DRIFTS,
  scopeBanner = null,
  tip = null,
  sirketTipi = null,
  sinirli = null,
  paymentList = null,
}: {
  /** Seçili şubenin tipi (KP-10): yabancı şubede Nakit planı sekmesi yok */
  tip?: SubeTipi | null;
  /**
   * Ödeme listesinin verisi (Liste › Ödeme listesi: tedarikçi kartlarının IBAN'ı, satır alanları, ödeyen); okunamadıysa
   * null, düğme çıkmaz
   */
  paymentList?: PaymentListProps | null;
  /** Şirket tipi (Ayarlar › Şirket tipi): Yeni hatırlatıcı'nın şablon kartlarını süzer; null: seçilmedi */
  sirketTipi?: SirketTipi | null;
  /** Şube kipinin çipi, şubesi seçilmemiş faturalar ve İşletme geneli bölümü (sunucu bileşeni; branch-area.tsx) */
  scopeBanner?: ReactNode;
  today: string;
  items: UpcomingItem[];
  /** Vadesi 45 günden sonra olan ödenmemiş faturalar ve faturasız borçlar (yalnız takvimde) */
  laterInvoices?: UpcomingItem[];
  /** Tedarikçinin hesabındaki sayılmamış ödemeyle tamamen karşılananlar (listede yok; altta kapalı kutuda) */
  covered?: UpcomingItem[];
  reminders: Reminder[];
  recipients: Recipient[];
  log: LogRow[];
  fixedExpenses: FixedRow[];
  email: EmailStatus;
  settings: NotifySettings;
  invoiceSource: Record<number, string>;
  /** Son 30 günde "Ödendi" işaretlenenler (geri alınabilir) */
  recentPaid?: RecentPaid[];
  /** Haftalık özetin satırı (E-posta bildirimleri içinde); okunamadıysa null */
  weekly?: WeeklyPanel | null;
  /** Şubelerle sınırlı yönetici (docs/ROLLER.md): E-posta bildirimleri'nin ortak ayarları salt okunur; null: bugünkü gibi */
  sinirli?: SinirliBildirim | null;
  /**
   * Sabit gidere bağlı tutarlı hatırlatıcının tutarı Giderler'deki sürümden farklı (denetim E-46; src/lib/cash-plan.ts
   * fixedReminderDrifts): nakit planı hatırlatıcıdaki tutarı öder
   */
  drifts?: (ReminderDrift & { text: string })[];
}) {
  const dil = useDil();
  const soz = useMetin(odemelerMetin);
  const ortak = useMetin(odemelerOrtakMetin);
  const { money, num, tarih, tl } = useBicim();
  const [sourceRaw, setSource] = useQueryState<Source>("kaynak", "tumu");
  const source = oneOf(sourceRaw, SOURCES, "tumu");
  const [rangeRaw, setRange] = useQueryState<string>("aralik", "");
  const range = parseSummaryRange(rangeRaw);
  const [viewRaw, setView] = useQueryState<View>("gorunum", "liste");
  const view = oneOf(viewRaw, VIEWS, "liste");
  const thisMonth = today.slice(0, 7);
  const [monthRaw, setMonth] = useQueryState<string>("ay", thisMonth);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(monthRaw) ? monthRaw : thisMonth;

  const [editing, setEditing] = useState<{ reminder: Reminder | null; date?: string } | null>(null);
  // `?yeni=<şablon>` (şablonlu bağlantı): ekleme sayfası o şablonla dolu açılır; kapanınca adres
  // temizlenir (yenileme yeniden açmasın). Bilinmeyen şablon yok sayılır
  const [yeni, setYeni] = useQueryState<string>("yeni", "");
  const urlPreset = isPresetKey(yeni) ? yeni : null;
  const sheet = editing ?? (urlPreset ? { reminder: null, preset: urlPreset } : null);
  const closeSheet = () => {
    setEditing(null);
    if (yeni) setYeni("");
  };
  const [dueFor, setDueFor] = useState<UpcomingItem | null>(null);
  const [removing, setRemoving] = useState<Reminder | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [listPending, start] = useActionTransition();
  const router = useRouter();
  const fabRef = useRef<HTMLButtonElement>(null);
  const fabBlocked = useFabBlocked(fabRef);

  // Takvim için: listenin ufkundan (45 gün) sonraki tarihi olan hatırlatıcılar (yıllık, erken ödenmiş, ileri
  // ertelenmiş) ve faturalar. Listede ve özette görünmez; takvimde kendi ayında görünür, gün sayfasından ödenebilir.
  const later = useMemo(() => [...laterReminderItems(reminders, today), ...laterInvoices], [reminders, today, laterInvoices]);
  const laterKeys = useMemo(() => new Set(later.map(itemKey)), [later]);
  const allItems = useMemo(() => [...items, ...later], [items, later]);
  // İyimser görünüm: "Ödendi", ertele, aç/kapa ve sil sunucu yanıtını beklemeden görünür; hata olursa geri döner
  const [visibleAll, hideItem] = useOptimistic(allItems, (state, h: ItemHide) =>
    state.filter((i) => ("key" in h ? itemKey(i) !== h.key : !(i.source === "reminder" && i.sourceId === h.reminderId))),
  );
  const visible = useMemo(() => visibleAll.filter((i) => !laterKeys.has(itemKey(i))), [visibleAll, laterKeys]);
  const visibleLater = useMemo(() => visibleAll.filter((i) => laterKeys.has(itemKey(i))), [visibleAll, laterKeys]);
  const [list, patchList] = useOptimistic(reminders, (state, p: ReminderPatch) =>
    p.type === "remove" ? state.filter((r) => r.id !== p.id) : state.map((r) => (r.id === p.id ? { ...r, active: p.active } : r)),
  );
  const { busy, pay, postpone } = usePaymentActions((key) => hideItem({ key }));
  // Kart başına bekleme: bir ödemenin isteği sürerken öteki kartlar ödenebilir
  const pendingFor = (item: UpcomingItem) => busy(itemKey(item)) || listPending;
  const pending = listPending;
  const byId = useMemo(() => new Map(list.map((r) => [r.id, r])), [list]);
  const existingTitles = useMemo(() => new Set(reminders.map((r) => fold(r.title))), [reminders]);

  const shown = source === "tumu" ? visible : visible.filter((i) => i.source === SOURCE_OF[source]);
  const sums = summarize(shown, today);
  const filtered = range ? shown.filter((i) => inSummaryRange(i.dueDate, range, today)) : shown;
  const sum = (l: { amount: number | null }[]) => l.reduce((a, i) => a + (i.amount ?? 0), 0);
  const counts = countBySource(visible);
  const invoiceCount = counts.invoice;
  const cariCount = counts.cari;

  const actionsFor = (item: UpcomingItem): MenuAction[] => {
    const out: MenuAction[] = [];
    // Gecikmiş ödeme bugünden ertelenir (eski vadeden sayılsa yine gecikmiş kalırdı)
    const week = postponeDate(item.dueDate, "week", today);
    const monthLater = postponeDate(item.dueDate, "month", today);
    switch (item.source) {
      case "reminder": {
        const r = byId.get(item.sourceId);
        if (r) out.push({ key: "edit", label: soz.duzenle, icon: Pencil, onSelect: () => setEditing({ reminder: r }) });
        if (!item.projected) {
          const keep = item.repeat !== "none" ? soz.tekrarAyniGundenSurer : "";
          // Tekrar edende yeni tarih sıradaki dönemin günü ya da sonrası olursa (aylıkta "1 ay", haftalıkta "1 hafta")
          // aynı ödeme o gün iki kez görünür, iki kez ödenebilirdi: seçenek kapalı, nedeni altında yazar
          const step = (by: "week" | "month", label: string, icon: typeof ClockArrowUp) => {
            const plan = r ? postponePlan(r, by, today) : { target: by === "week" ? week : monthLater, next: null, conflict: false };
            out.push({
              key: by,
              label,
              hint: plan.conflict && plan.next ? soz.siradakiDonemleCakisir(tarih(plan.next)) : `${tarih(plan.target)}${keep}`,
              icon,
              disabled: plan.conflict,
              onSelect: () => postpone(item, by),
            });
          };
          step("week", soz.n1HaftaErtele, ClockArrowUp);
          step("month", soz.n1AyErtele, CalendarClock);
        }
        if (r) out.push({ key: "delete", label: soz.sil, icon: Trash2, tone: "danger", onSelect: () => setRemoving(r) });
        break;
      }
      case "invoice": {
        const parasut = invoiceSource[item.sourceId] === "parasut";
        out.push({ key: "due", label: soz.vadeTarihi, hint: item.detail?.includes(soz.vadeTahmini) ? soz.suAnTahminiVade : tarih(item.dueDate), icon: CalendarDays, onSelect: () => setDueFor(item) });
        // Eşitleme ertelenen vadeyi korur; yalnız Paraşüt'te vade değişirse o gelir (sync.ts, syncedDueDate)
        const note = parasut ? soz.parasutTeVadeDegisirse : "";
        out.push({ key: "week", label: soz.vadeyi1HaftaErtele, hint: `${tarih(week)}${note}`, icon: ClockArrowUp, onSelect: () => postpone(item, "week") });
        out.push({ key: "month", label: soz.vadeyi1AyErtele, hint: `${tarih(monthLater)}${note}`, icon: CalendarClock, onSelect: () => postpone(item, "month") });
        break;
      }
      case "cari": {
        // Faturasız borç: düzenleme tedarikçinin sayfasında (Borcu düzenle), vade ertelenir
        const href = item.href;
        if (href) out.push({ key: "edit", label: soz.duzenle, hint: soz.tedarikcininSayfasinda, icon: Pencil, onSelect: () => router.push(`${href}?borc=${item.sourceId}`) });
        out.push({ key: "week", label: soz.vadeyi1HaftaErtele, hint: tarih(week), icon: ClockArrowUp, onSelect: () => postpone(item, "week") });
        out.push({ key: "month", label: soz.vadeyi1AyErtele, hint: tarih(monthLater), icon: CalendarClock, onSelect: () => postpone(item, "month") });
        break;
      }
      default:
        unreachable(item.source);
    }
    return out;
  };

  const card = (item: UpcomingItem, i: number) => (
    <PaymentCard
      key={itemKey(item)}
      item={item}
      index={i}
      source={sourceOf(item, invoiceSource)}
      anchorDate={anchorOf(item, byId)}
      pending={pendingFor(item)}
      onPaid={() => pay(item)}
      actions={actionsFor(item)}
      onSeparate={item.hint?.kind === "link" ? () => separate(item) : undefined}
      swipe
    />
  );

  // İpucundaki "Ayrı alım": fatura bu faturasız alımların faturası değil (aday bir daha önerilmez; geri alınabilir)
  const separate = (item: UpcomingItem) => {
    const h = item.hint;
    if (h?.kind !== "link") return;
    start(async () => {
      const r = await dismissLinkCandidate({ debtIds: h.debtIds, invoiceId: h.invoiceId });
      if (!r.ok) return void toast.error(r.error);
      toast.success(soz.ayriAlimIsaretlendi, {
        description: soz.faturasiArtikFaturasizAlimla(item.title),
        duration: 8000,
        action: {
          label: soz.geriAl,
          onClick: () =>
            start(async () => {
              const u = await dismissLinkCandidate({ debtIds: h.debtIds, invoiceId: h.invoiceId, undo: true });
              if (!u.ok) toast.error(u.error);
            }),
        },
      });
    });
  };

  // Hesaptaki ödemeyle karşılananlar: "Borçlara say" parayı kalıcı olarak sayar (rakamlar değişmez)
  const coveredBy = useMemo(() => {
    const m = new Map<number, { cardId: number; title: string; items: UpcomingItem[] }>();
    for (const i of covered) {
      if (i.supplierId === undefined) continue;
      const g = m.get(i.supplierId) ?? { cardId: i.supplierId, title: i.title, items: [] };
      g.items.push(i);
      m.set(i.supplierId, g);
    }
    return [...m.values()];
  }, [covered]);
  const applyCredit = (cardId: number, title: string) =>
    start(async () => {
      const r = await applySupplierCredit({ cardId });
      if (!r.ok) return void toast.error(r.error);
      toast.success(soz.hesaptakiBorclaraSayildi(title, tl(r.data.total, 2)), { description: r.data.lines.map((l) => `${l.label} ${tl(l.amount, 2)}`).join(" · ") });
    });

  // Takvim: listedeki ödemeler, ufuktan (45 gün) sonraki şimdiki dönemler ve tekrar edenlerin ileriki dönemleri
  // (yalnız bilgi). Ay toplamı ve gün sayfası da bundan.
  const entries = useMemo(() => {
    const laterShown = source === "tumu" ? visibleLater : visibleLater.filter((i) => i.source === SOURCE_OF[source]);
    // Tekrar eden hatırlatıcıların ileriki dönemleri yalnız hatırlatıcılar gösterilirken
    return calendarEntries(month, today, [...shown, ...laterShown], list, source === "tumu" || source === "hatirlatici");
  }, [month, shown, visibleLater, list, source, today]);
  const dayEntries = day ? entries.filter((e) => e.date === day) : [];

  const toggleActive = (r: Reminder, active: boolean) =>
    start(async () => {
      patchList({ type: "active", id: r.id, active });
      if (!active) hideItem({ reminderId: r.id });
      const res = await setReminderActive(r.id, active);
      if (!res.ok) toast.error(res.error);
    });

  const remove = (r: Reminder) => {
    setRemoving(null);
    start(async () => {
      patchList({ type: "remove", id: r.id });
      hideItem({ reminderId: r.id });
      const res = await deleteReminder(r.id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(soz.silindi(r.title));
    });
  };

  const add = (date?: string) => setEditing({ reminder: null, date });

  return (
    <>
      {/* Nakit planı (önümüzdeki 6 hafta) sekmeden açılır; telefonda da (docs/planlar/ux-sade.md K7) */}
      <PageHeader
        path="/panel/hatirlaticilar"
        dil={dil}
        title={soz.odemeler}
        description={soz.kiraVergiSgkMaas}
        actions={
          <Button onClick={() => add()} className="max-lg:hidden">
            <Plus size={16} /> {soz.odemeEkle}
          </Button>
        }
        tabs={<SectionTabs section="odeme" current="/panel/hatirlaticilar" role="admin" tip={tip} dil={dil} />}
      />
      {scopeBanner}

      {/* Özet karoları: dokununca liste o aralığa süzülür */}
      <div className="mb-4 grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4 lg:mb-6 lg:gap-6" role="group" aria-label={soz.ozetVeAralikSuzgeci}>
        {TILES(soz).map((t) => {
          const s = sums[t.key];
          const on = range === t.key;
          const alert = t.key === "gecikmis" && s.count > 0;
          return (
            <button
              key={t.key}
              type="button"
              aria-pressed={on}
              onClick={() => {
                setRange(on ? "" : t.key);
                if (view === "takvim") setView("liste");
              }}
              className={cn(
                "flex min-h-[6.5rem] cursor-pointer flex-col justify-between gap-2 rounded-card p-3.5 text-left transition-[background-color,box-shadow,transform] focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-offset-2 focus-visible:outline-none active:scale-[0.98]",
                on ? "bg-ink text-on-solid shadow-[0_8px_24px_rgba(0,0,0,0.16)]" : alert ? "bg-bad-soft ring-1 ring-bad/15 ring-inset hover:ring-bad/30" : "bg-panel hover:bg-panel-deep/60",
              )}
            >
              <span className="flex items-center justify-between gap-2">
                <span className={cn("text-[13px] leading-5 font-medium", on ? "text-on-solid/80" : alert ? "text-bad" : "text-ink-mute")}>{t.label}</span>
                <span
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-lg [&>svg]:size-[15px]",
                    on ? "bg-on-solid/15 text-on-solid" : alert ? "bg-surface text-bad" : "border border-line-strong bg-surface text-ink",
                  )}
                  aria-hidden="true"
                >
                  <t.icon strokeWidth={1.9} />
                </span>
              </span>
              <span>
                <span className="flex items-baseline gap-1.5">
                  <span className={cn("text-2xl leading-7 font-semibold tracking-tight tabular", on ? "text-on-solid" : alert ? "text-bad" : "text-ink")}>{num(s.count)}</span>
                  <span className={cn("text-[13px]", on ? "text-on-solid/70" : "text-ink-mute")}>{soz.odeme(s.count)}</span>
                </span>
                <span className={cn("mt-0.5 block text-[13px] leading-5 tabular", on ? "text-on-solid/80" : alert ? "font-medium text-bad" : "text-ink-mute")}>
                  {s.count ? money(s.total) : t.empty}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {drifts.length ? (
        // Satır başına eylemli liste: Ayrıntı açık başlar (docs/planlar/ux-sade.md §4.4)
        <Notice
          tone="warn"
          risk="para"
          live="polite"
          defaultOpen
          className="mb-4"
          title={soz.hatirlaticininTutariSabitGiderden(new Set(drifts.map((d) => d.reminderId)).size)}
          text={soz.nakitPlaniHatirlaticidakiTutari}
        >
          <p>{soz.tutariGuncelleyinYaDa}</p>
          <ul className="mt-2 space-y-1.5">
            {drifts.map((d) => {
              const r = byId.get(d.reminderId);
              return (
                <li key={`${d.reminderId}@${d.month}`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="min-w-0 text-[13px] break-words text-ink">{d.text}</span>
                  {r ? (
                    <Button variant="secondary" size="sm" className="pointer-coarse:h-11" onClick={() => setEditing({ reminder: r })}>
                      <Pencil size={14} aria-hidden="true" /> {soz.duzenle}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Notice>
      ) : null}

      <div className="grid gap-4 lg:gap-6 xl:grid-cols-12 xl:items-start">
        <Card className="xl:col-span-8">
          <div className="flex flex-wrap items-center gap-2 px-3 pt-3 sm:px-5 sm:pt-4">
            <Segmented<View>
              label={soz.gorunum}
              value={view}
              onChange={setView}
              options={[
                {
                  value: "liste",
                  label: (
                    <>
                      <List size={14} aria-hidden="true" /> {soz.liste}
                    </>
                  ),
                },
                {
                  value: "takvim",
                  label: (
                    <>
                      <CalendarDays size={14} aria-hidden="true" /> {soz.takvim}
                    </>
                  ),
                },
              ]}
            />
            {invoiceCount || cariCount ? (
              <Segmented<Source>
                label={soz.kaynak}
                value={source}
                onChange={setSource}
                options={[
                  { value: "tumu", label: soz.tumu, count: visible.length },
                  { value: "hatirlatici", label: soz.hatirlatici, count: counts.reminder },
                  ...(invoiceCount ? [{ value: "fatura" as const, label: soz.fatura, count: invoiceCount }] : []),
                  ...(cariCount ? [{ value: "cari" as const, label: soz.faturasizBorc, count: cariCount }] : []),
                ]}
              />
            ) : null}
            {range && view === "liste" ? (
              <button
                type="button"
                onClick={() => setRange("")}
                className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full bg-ink px-3 text-[13px] font-medium text-on-solid pointer-coarse:h-11"
                aria-label={soz.suzgeciniKaldir(RANGE_LABEL(soz)[range])}
              >
                {RANGE_LABEL(soz)[range]} <X size={14} aria-hidden="true" />
              </button>
            ) : null}
            {/* Ödeme listesi: görünen kalemlerden IBAN'lı tek metin (kopyala, WhatsApp); hiçbir kaydı değiştirmez */}
            {paymentList && view === "liste" && filtered.length ? (
              <PaymentListShare
                items={filtered}
                data={paymentList}
                metinScope={[range ? RANGE_LABEL(odemelerMetin.tr)[range] : odemelerMetin.tr.gecikenlerVeOnumuzdekiGun(UPCOMING_HORIZON_DAYS), source === "tumu" ? null : SOURCE_LABEL(odemelerMetin.tr)[source]].filter(Boolean).join(" · ")}
                scope={[range ? RANGE_LABEL(soz)[range] : soz.gecikenlerVeOnumuzdekiGun(UPCOMING_HORIZON_DAYS), source === "tumu" ? null : SOURCE_LABEL(soz)[source]].filter(Boolean).join(" · ")}
                today={today}
              />
            ) : null}
          </div>

          <CardContent className="px-3 pt-4 sm:px-5">
            {view === "takvim" ? (
              <CalendarView month={month} onMonth={setMonth} today={today} entries={entries} onDay={setDay} />
            ) : visible.length === 0 ? (
              <EmptyState
                title={soz.yaklasanOdemeYok}
                description={soz.kiraVergiYaDa}
                action={
                  <Button variant="secondary" onClick={() => add()} className="max-sm:h-12">
                    <Plus size={16} /> {soz.odemeEkle}
                  </Button>
                }
              />
            ) : filtered.length === 0 ? (
              <EmptyState
                title={range ? soz.odemeYok(RANGE_LABEL(soz)[range]) : EMPTY_TITLE(soz)[source]}
                description={range ? soz.buAraliktaSonGunu : soz.buKaynaktaOnumuzdekiGun(UPCOMING_HORIZON_DAYS)}
                action={
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setRange("");
                      setSource("tumu");
                    }}
                    className="max-sm:h-12"
                  >
                    {soz.suzgeciTemizle}
                  </Button>
                }
              />
            ) : (
              <div className="space-y-5">
                {TIMELINE_GROUPS.map((g) => {
                  const group = filtered.filter((i) => timelineGroup(i.dueDate, today) === g.key);
                  if (!group.length) return null;
                  return (
                    <section key={g.key} aria-label={soz.odeme2(ortak.grup[g.key], group.length)}>
                      <h3 className="mb-2 flex items-center justify-between gap-3 px-1">
                        <span className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                          <span className={cn("size-2 rounded-full", GROUP_DOT[g.key])} aria-hidden="true" />
                          {ortak.grup[g.key]}
                          <span className="font-normal text-ink-mute tabular">{group.length}</span>
                        </span>
                        <span className="text-[13px] text-ink-mute tabular">{money(sum(group))}</span>
                      </h3>
                      <ul className="space-y-2">{group.map(card)}</ul>
                    </section>
                  );
                })}
                <p className="px-1 text-xs leading-5 text-ink-mute">
                  {soz.gecikenlerVeOnumuzdekiGunDaha(UPCOMING_HORIZON_DAYS)}
                  <span className="sm:hidden">{soz.kartiSagaKaydirmakDa}</span>.
                </p>
              </div>
            )}
            {coveredBy.length ? (
              <details className="group/c mt-4 rounded-card bg-surface ring-1 ring-line">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-card px-4 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-accent/50 [&::-webkit-details-marker]:hidden">
                  <Wallet size={16} className="shrink-0 text-ink-mute" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-ink">{soz.hesaptakiOdemeyleKarsilananlar(num(covered.length))}</span>
                    <span className="block text-xs text-ink-mute">{soz.tedarikciyeOncedenYapilanOdeme}</span>
                  </span>
                  <ChevronDown size={16} className="shrink-0 text-ink-quiet transition-transform group-open/c:rotate-180" aria-hidden="true" />
                </summary>
                <ul className="divide-y divide-ink/[0.06] px-4 pb-1.5">
                  {coveredBy.map((g) => (
                    <li key={g.cardId} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-sm font-medium break-words text-ink">{g.title}</p>
                        <p className="mt-0.5 text-xs break-words text-ink-mute tabular">
                          {g.items.map((i) => `${i.detail ?? ""} ${tl(i.credited ?? 0, 2)}`.trim()).join(" · ")}
                        </p>
                      </div>
                      <Button size="sm" variant="secondary" disabled={pending} onClick={() => applyCredit(g.cardId, g.title)} className="shrink-0 pointer-coarse:h-11">
                        {soz.borclaraSay}
                      </Button>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
            <RecentPaidList items={recentPaid} />
          </CardContent>
        </Card>

        <NotificationsSection
          email={email}
          settings={settings}
          recipients={recipients}
          log={log}
          weekly={weekly ? <WeeklyRow weekly={weekly} emailConfigured={email.configured} sinirli={sinirli} /> : null}
          sinirli={sinirli}
          className="xl:col-span-4"
        />
      </div>

      <div className="mt-4">
        <AllReminders
          reminders={list}
          today={today}
          pending={pending}
          onAdd={() => add()}
          onEdit={(r) => setEditing({ reminder: r })}
          onRemove={setRemoving}
          onToggle={toggleActive}
        />
      </div>

      {/* Telefonda ekleme düğmesi: alt menünün üstünde, başparmak hizasında; aşağı kaydırırken gizlenir, yukarı
          kaydırınca gelir. E-posta bildirimlerinin ("Adres ekle") ya da bölüm açma okunun üstüne geldiğinde çekilir
          (fab-clear.ts): yanyana iki "Ekle" olmasın */}
      <div aria-hidden="true" className="h-20 lg:hidden" />
      <Fab
        ref={fabRef}
        onClick={() => add()}
        aria-label={soz.odemeEkle}
        aria-hidden={fabBlocked || undefined}
        tabIndex={fabBlocked ? -1 : undefined}
        className={cn(fabBlocked && "pointer-events-none translate-y-[calc(100%+1rem)] opacity-0")}
      >
        <Plus size={20} aria-hidden="true" /> {soz.ekle}
      </Fab>

      {day ? (
        <Sheet
          open
          onClose={() => setDay(null)}
          title={longDateTR(day, dil)}
          description={dayEntries.length ? soz.odeme3(dayEntries.length, money(sum(dayEntries.map((e) => e.item)))) : soz.buGunOdemeYok}
          footer={
            <Button
              variant="secondary"
              onClick={() => {
                const d = day;
                setDay(null);
                add(d);
              }}
              className="max-sm:h-12 max-sm:flex-1"
            >
              <Plus size={16} /> {soz.buGuneEkle}
            </Button>
          }
        >
          {dayEntries.length ? (
            <ul className="space-y-2">
              {dayEntries.map((e, i) =>
                e.forecast ? (
                  <ForecastRow key={e.key} entry={e} />
                ) : (
                  <PaymentCard
                    key={e.key}
                    item={e.item}
                    index={i}
                    source={sourceOf(e.item, invoiceSource)}
                    anchorDate={e.anchorDate}
                    pending={pendingFor(e.item)}
                    onSeparate={e.item.hint?.kind === "link" ? () => separate(e.item) : undefined}
                    onPaid={() => {
                      setDay(null);
                      pay(e.item);
                    }}
                    actions={actionsFor(e.item).map((a) => ({
                      ...a,
                      onSelect: () => {
                        setDay(null);
                        a.onSelect();
                      },
                    }))}
                  />
                ),
              )}
            </ul>
          ) : (
            <p className="rounded-card bg-panel px-4 py-6 text-center text-sm text-ink-mute">{day < today ? soz.buTarihteKayitliOdeme : soz.buGuneBirHatirlatici}</p>
          )}
        </Sheet>
      ) : null}

      {sheet ? (
        <ReminderSheet
          key={sheet.reminder ? sheet.reminder.id : "preset" in sheet ? `preset-${sheet.preset}` : `new-${sheet.date ?? ""}`}
          reminder={sheet.reminder}
          today={today}
          initialDate={"date" in sheet ? sheet.date : undefined}
          initialPreset={"preset" in sheet ? sheet.preset : null}
          existing={existingTitles}
          fixedExpenses={fixedExpenses}
          sirketTipi={sirketTipi}
          onClose={closeSheet}
          onDelete={(r) => {
            closeSheet();
            setRemoving(r);
          }}
        />
      ) : null}
      {dueFor ? <DueDateSheet key={dueFor.ref} item={dueFor} onClose={() => setDueFor(null)} /> : null}
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={soz.hatirlaticiSilinsinMi}
        description={
          removing
            ? soz.veSiradakiTarihleriKalici(removing.title)
            : undefined
        }
        confirmLabel={soz.hatirlaticiyiSil}
        pending={pending}
        onConfirm={() => {
          if (removing) remove(removing);
        }}
      />
    </>
  );
}
