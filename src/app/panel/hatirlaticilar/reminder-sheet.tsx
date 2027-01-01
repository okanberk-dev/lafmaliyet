"use client";

import { BellRing, Check, ChevronRight, Minus, Plus, Repeat, Sparkles, Trash2 } from "lucide-react";
import Link from "next/link";
import { createContext, useContext, useId, useMemo, useState } from "react";
import { toast } from "sonner";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { fold, matches, SearchField } from "@/components/ui/filters";
import { Field, Input, NumberInput, Select, Textarea } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { BRANCH_REQUIRED, EXPENSE_SHARED } from "@/lib/branches";
import type { FixedPeriod, FixedSection } from "@/lib/calc/types";
import type { Dil } from "@/lib/dil";
import { belirsizMi, bicim, sayiYa } from "@/lib/dil/bicim";
import { cozHata } from "@/lib/dil/hata";
import { belirsizSozu } from "@/lib/dil/sayi-metin";
import { taslakSayisi } from "@/lib/dil/taslak-sayi";
import {
  addDays,
  fixedReminderText,
  isLastDayOfMonth,
  longDateTR,
  presetAnchor,
  presetByKey,
  presetCardKeys,
  PRESET_CARD_META,
  presetDraft,
  presetFirstDate,
  REMINDER_KINDS,
  REMINDER_REPEATS,
  reminderCategory,
  repeatLabel,
  MUHTASAR_ROLLERI,
  muhtasarRoluGuess,
  muhtasarRoluShown,
  type MuhtasarRolu,
  type ReminderKind,
  type ReminderRepeat,
} from "@/lib/reminders";
import { odemelerOrtakMetin } from "@/lib/odemeler-ortak-metin";
import { cn } from "@/lib/utils";
import type { SirketTipi } from "@/lib/vergi/sirket";
import { addFixedExpenseReminder, saveReminder, setInvoiceDueDate } from "@/server/actions/reminders";

import { odemelerMetin } from "./odemeler-metin";
import { CategoryWell } from "./payment-ui";
import { Sheet, SHEET_BTN } from "./sheet";

export interface Reminder {
  id: number;
  title: string;
  kind: ReminderKind;
  amount: number | null;
  dueDate: string;
  anchorDate: string;
  repeat: ReminderRepeat;
  remindDaysBefore: number;
  note: string | null;
  active: boolean;
  lastDoneAt: string | null;
  /** Ödemenin şubesi; boş: işletme geneli */
  branchId: string | null;
  /** Muhtasar rolü (src/lib/reminders.ts MuhtasarRolu); seçilmemişse null, başlıktan bulunur */
  muhtasarRolu: MuhtasarRolu | null;
}

/**
 * Ödemelerin şubeleri (docs/SUBE.md › Ödemeler, Yeni kaydın şubesi): seçenekler (etkin fiziksel şubeler) ve yeni ödemenin
 * varsayılanı (seçili şube; "Tümü"nde tek etkin fiziksel şube varsa o, birden çoksa "" = sorulur, şube seçilene dek
 * kaydedilmez; işletme geneli `EXPENSE_SHARED` yalnız açıkça seçilince). Tek şube varken şube alanı gösterilmez.
 */
export interface PaymentBranches {
  options: readonly { id: string; name: string }[];
  defaultId: string;
  /** "İşletme geneli" seçeneği yok (şubelerle sınırlı yönetici, işletme geneli onun değil) */
  noShared?: true;
  /**
   * Bildirim adresinde tek seçenekle seçilen şubeler (kasalar): bütün Türk lirası şubeleri, yalnız yurt dışı şubesi varken; şubelerle
   * sınırlı yöneticide onun şubelerinin hepsi. Verilmezse seçenek yok
   */
  anaIds?: readonly string[];
}

export const PaymentBranchesContext = createContext<PaymentBranches>({ options: [], defaultId: "" });

export interface FixedRow {
  id: number;
  name: string;
  /** Kalemin taban tutarı ve dönemi (KDV hariç; sürümler bunların üstüne) */
  amount: number;
  basePeriod: FixedPeriod;
  /** Gelecek ayın (varsayılan ilk ödeme) dönemi: listede günlükler bununla ayrılır */
  period: FixedPeriod;
  section: FixedSection;
  /** Kalemin kendi KDV oranı; boşsa bölümün varsayılanı */
  vatRate: number | null;
  /** Ödemeden kesilen stopaj oranı (saklı stopaj profili, src/lib/bordro/stopaj.ts; 0 = yok): tutar bankadan çıkan net */
  withholdingRate: number;
  versions: { fromMonth: string; period: FixedPeriod; amount: number }[];
  /** Bitiş ayı (bu ay ya da sonrası; bitmişler listelenmez): ilk ödeme en geç bu ayda (E-62) */
  endMonth: string | null;
  /** "Tümü"de birden çok kasa açıkken kalemin şubesi ("Marina", "İşletme geneli"); tek şubede ya da tek kasada null */
  branchName?: string | null;
  /** Bu ödemenin hatırlatıcısı var (ayniOdeme: başka şubenin aynı adlısı sayılmaz) */
  listede: boolean;
}

/**
 * Telefonda alanlar: dokunmatikte form bileşeninin 44px'i (pointer-coarse:h-11) geçerli, fareli dar ekranda 48px.
 * Yazı 16px olduğu için iOS yakınlaştırmaz.
 */
const BIG = "max-sm:h-12";

/** Başlıktan tür tahmini (yeni hatırlatıcıda tür elle seçilmediyse) */
function guessKind(title: string, dil: Dil = "tr"): ReminderKind | null {
  const t = fold(title);
  if (dil === "en") {
    if (/(^|\s)(vat|tax|taxes|withholding|social security)(\s|$)/.test(t)) return "vergi";
    if (/(^|\s)(rent|service charge)(\s|$)/.test(t)) return "kira";
    if (/(^|\s)(salary|salaries|wages?|payroll)(\s|$)/.test(t)) return "maas";
    if (/(^|\s)(invoice|bill|electricity|gas|water|phone|subscription)(\s|$)/.test(t)) return "fatura";
  }
  if (/(kdv|vergi|sgk|muhtasar|stopaj|beyan|bagkur|damga)/.test(t)) return "vergi";
  if (/(kira|aidat)/.test(t)) return "kira";
  if (/(maas|ucret|avans|bordro)/.test(t)) return "maas";
  if (/(fatura|elektrik|dogalgaz|internet|telefon|abonelik)|(^|\s)su(\s|$)/.test(t)) return "fatura";
  return null;
}

interface Draft {
  title: string;
  kind: ReminderKind;
  amount: string;
  dueDate: string;
  repeat: ReminderRepeat;
  before: string;
  note: string;
  endOfMonth: boolean;
  /** Şablondan geldiyse adı (başlıkta gösterilir) */
  preset?: string;
  /** "Özel" kartı: boş başlık, tür yazılan başlıktan bulunur */
  ozel?: true;
}

function draftOf(r: Reminder, dil: Dil = "tr"): Draft {
  const { num } = bicim(dil);
  return {
    title: r.title,
    kind: r.kind,
    amount: r.amount !== null ? num(r.amount, 2, Number.isInteger(r.amount) ? 0 : 2) : "",
    dueDate: r.dueDate,
    repeat: r.repeat,
    before: String(r.remindDaysBefore),
    note: r.note ?? "",
    endOfMonth: Number(r.anchorDate.slice(8, 10)) >= 31,
  };
}

/** Şablonun kart ve form adı (başlığı değil: kayda giden başlık iki dilde de Türkçe) */
const sablonAdi = (key: string, dil: Dil = "tr"): string | undefined => (odemelerOrtakMetin(dil).sablon as Record<string, string>)[key];

/**
 * Şablonun taslağı (kart ya da `?yeni=<şablon>`; Vergi ekranının bağlantı şablonları da, src/lib/reminders.ts
 * TAX_LINK_PRESETS); "ozel" boş başlıkla
 */
function presetDraftOf(key: string, today: string, initialDate?: string, dil: Dil = "tr"): Draft {
  const soz = odemelerMetin(dil);
  if (key === "ozel") return { title: "", kind: "odeme", amount: "", dueDate: initialDate ?? today, repeat: "monthly", before: "3", note: "", endOfMonth: false, preset: soz.ozel, ozel: true };
  const p = presetByKey(key)!;
  const d = presetDraft(p, initialDate && initialDate > today ? initialDate : today);
  return { ...d, amount: "", before: String(d.remindDaysBefore), preset: sablonAdi(key, dil) };
}

/** Şablon anahtarı mı (`?yeni=` adresten gelir; kartlı ya da Vergi'nin bağlantı şablonu; bilinmeyen değer yok sayılır) */
export function isPresetKey(key: string | null | undefined): key is string {
  return Boolean(key) && presetByKey(key!) !== null;
}

/**
 * Yeni hatırlatıcı ve düzenleme. Yenide önce şablon kartları (KDV, Muhtasar, SGK, Geçici vergi, Maaş, Kira,
 * Abonelik, kurumlar vergisi, ÇTV, ilan-reklam, Özel) ve "Sabit giderlerden ekle"; şablon başlık, gün, tekrar ve haber
 * gününü doldurur. Kartlar şirket tipine göre süzülür (presetCardKeys): şahısta kurumlar vergisi yerine yıllık gelir
 * vergisinin iki taksidi; tip seçilmemişse bugünkü liste. `initialPreset` (şablonlu bağlantı, `?yeni=<şablon>`) formu
 * o şablonla açar; her tipte.
 */
export function ReminderSheet({
  reminder,
  today,
  initialDate,
  initialPreset,
  existing,
  fixedExpenses,
  sirketTipi = null,
  onClose,
  onDelete,
}: {
  reminder: Reminder | null;
  today: string;
  /** Takvimde bir güne dokunup "Bu güne ekle" denince: Özel şablonun tarihi */
  initialDate?: string;
  /** Şablonla dolu açılış (şablon anahtarı, presetByKey); geri düğmesi şablon kartlarına döner */
  initialPreset?: string | null;
  existing: Set<string>;
  fixedExpenses: FixedRow[];
  /** Şirket tipi (Ayarlar › Şirket tipi); şablon kartlarını süzer, null: seçilmedi (bugünkü kartlar) */
  sirketTipi?: SirketTipi | null;
  onClose: () => void;
  onDelete: (r: Reminder) => void;
}) {
  const dil = useDil();
  const soz = useMetin(odemelerMetin);
  const { tarih } = useBicim();
  const preset = !reminder && isPresetKey(initialPreset) ? initialPreset : null;
  const [step, setStep] = useState<"pick" | "form" | "fixed">(reminder || preset ? "form" : "pick");
  const [draft, setDraft] = useState<Draft | null>(reminder ? draftOf(reminder, dil) : preset ? presetDraftOf(preset, today, initialDate, dil) : null);

  const choose = (key: string) => {
    setDraft(presetDraftOf(key, today, initialDate, dil));
    setStep("form");
  };

  if (step === "fixed") return <FixedSheet rows={fixedExpenses} today={today} onBack={() => setStep("pick")} onClose={onClose} />;

  if (step === "form" && draft)
    return (
      <FormSheet
        key={draft.preset ?? "edit"}
        reminder={reminder}
        initial={draft}
        today={today}
        onBack={reminder ? undefined : () => setStep("pick")}
        onClose={onClose}
        onDelete={onDelete}
      />
    );

  const usableFixed = fixedExpenses.filter((f) => f.period !== "gunluk").length;
  return (
    <Sheet
      open
      onClose={onClose}
      title={initialDate ? soz.yeniHatirlatici(tarih(initialDate)) : soz.yeniHatirlatici2}
      description={initialDate ? soz.ozelISecersenizBu : soz.birSablonSecinBaslik}
      size="lg"
    >
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {presetCardKeys(sirketTipi).map((key) => {
          const c = { key, ...PRESET_CARD_META[key] };
          const p = presetByKey(key)!;
          const first = presetFirstDate(p, today);
          const exists = existing.has(fold(p.title));
          return (
            <li key={c.key}>
              <button
                type="button"
                onClick={() => choose(c.key)}
                className="relative flex h-full min-h-[7.5rem] w-full cursor-pointer flex-col items-start gap-2 rounded-card bg-panel p-3 text-left ring-1 ring-transparent transition-[box-shadow,transform] ring-inset hover:ring-ink/15 focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none active:scale-[0.98]"
              >
                <CategoryWell category={c.category} size="md" />
                <span className="min-w-0">
                  <span className="block text-[15px] leading-5 font-semibold text-ink">{sablonAdi(key, dil)}</span>
                  <span className="mt-0.5 block text-xs leading-4 text-ink-mute">{repeatLabel(p.repeat, first, presetAnchor(p, first), dil)}</span>
                  <span className="mt-0.5 block text-xs leading-4 text-ink-mute tabular">{soz.ilk(tarih(first))}</span>
                </span>
                {exists ? (
                  <Badge tone="gray" className="absolute top-2.5 right-2.5">
                    {soz.varSoz}
                  </Badge>
                ) : null}
              </button>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            onClick={() => choose("ozel")}
            className="flex h-full min-h-[7.5rem] w-full cursor-pointer flex-col items-start gap-2 rounded-card bg-surface p-3 text-left ring-1 ring-line-strong ring-inset transition-[box-shadow,transform] hover:ring-ink/25 focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none active:scale-[0.98]"
          >
            <span className="flex size-9 items-center justify-center rounded-[10px] bg-ink text-on-solid" aria-hidden="true">
              <Sparkles size={17} />
            </span>
            <span>
              <span className="block text-[15px] leading-5 font-semibold text-ink">{soz.ozel}</span>
              <span className="mt-0.5 block text-xs leading-4 text-ink-mute">{soz.basligiGunuVeTekrari}</span>
            </span>
          </button>
        </li>
      </ul>

      <button
        type="button"
        onClick={() => setStep("fixed")}
        className="mt-3 flex min-h-16 w-full cursor-pointer items-center gap-3 rounded-card bg-surface p-3 text-left ring-1 ring-line-strong ring-inset hover:ring-ink/25 focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-panel text-ink" aria-hidden="true">
          <Repeat size={17} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-ink">{soz.sabitGiderlerdenEkle}</span>
          <span className="block text-xs text-ink-mute">{usableFixed ? soz.kiraAidatInternetSabit(usableFixed) : soz.giderlerMaaslarSabitGiderler}</span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-ink-quiet" aria-hidden="true" />
      </button>
      <p className="mt-3 text-xs leading-5 text-ink-mute">
        {soz.vergiTarihleriGenelTakvimdir}
      </p>
    </Sheet>
  );
}

function FormSheet({
  reminder,
  initial,
  today,
  onBack,
  onClose,
  onDelete,
}: {
  reminder: Reminder | null;
  initial: Draft;
  today: string;
  onBack?: () => void;
  onClose: () => void;
  onDelete: (r: Reminder) => void;
}) {
  const dil = useDil();
  const soz = useMetin(odemelerMetin);
  const ortak = useMetin(odemelerOrtakMetin);
  const { money, tutarOku, tarih } = useBicim();
  const formId = useId();
  const [pending, start] = useActionTransition();
  const [title, setTitle] = useState(initial.title);
  const [kind, setKind] = useState<ReminderKind>(initial.kind);
  const [kindTouched, setKindTouched] = useState(Boolean(reminder || !initial.ozel));
  const [amount, setAmount] = useState(initial.amount);
  useYazimDili(dil, (yazildigi) => setAmount((t) => taslakSayisi(t, yazildigi, dil)));
  const [dueDate, setDueDate] = useState(initial.dueDate);
  const [repeat, setRepeat] = useState<ReminderRepeat>(initial.repeat);
  const [before, setBefore] = useState(initial.before);
  const [note, setNote] = useState(initial.note);
  const [endOfMonth, setEndOfMonth] = useState(initial.endOfMonth);
  const branches = useContext(PaymentBranchesContext);
  const [branchId, setBranchId] = useState(reminder ? (reminder.branchId ?? EXPENSE_SHARED) : branches.defaultId);
  const showBranch = branches.options.length > 1 || Boolean(reminder?.branchId);
  // Muhtasar rolü (src/lib/reminders.ts MuhtasarRolu): seçilmemişse başlıktan bulunan gösterilir, yalnız seçilince saklanır
  const [rolu, setRolu] = useState<MuhtasarRolu | null>(reminder?.muhtasarRolu ?? null);
  const [roluTouched, setRoluTouched] = useState(false);
  const roluGuess = muhtasarRoluGuess({ kind, title });
  const roluShown = muhtasarRoluShown({ kind, rolu, guess: roluGuess, saved: reminder?.muhtasarRolu ?? null }, dil);

  const okunan = amount.trim() ? tutarOku(amount) : null;
  const amt = sayiYa(okunan);
  const amountError = belirsizMi(okunan) ? belirsizSozu(amount, dil) : amount.trim() && (amt === null || amt < 0) ? soz.sayiGirinOr12 : null;
  const beforeN = sayiYa(tutarOku(before));
  const beforeError = beforeN === null || !Number.isInteger(beforeN) || beforeN < 0 || beforeN > 60 ? soz.n0Ile60Arasinda : null;
  const invalid = !title.trim() || !dueDate || Boolean(amountError || beforeError);
  const monthly = repeat === "monthly" || repeat === "quarterly";
  const lastDay = Boolean(dueDate) && isLastDayOfMonth(dueDate);
  const eom = monthly && lastDay && (endOfMonth || dueDate.endsWith("-31"));
  const step = (d: number) => setBefore(String(Math.max(0, Math.min(60, Math.round((beforeN ?? 0) + d)))));

  // E-postanın ne zaman gideceği (dueNotifications: önceden · son gün · gecikince)
  const notice = (() => {
    if (!dueDate || beforeError) return null;
    if (dueDate < today) return soz.buTarihGecmisteOdeme;
    if (dueDate === today) return soz.sonGunBugunBir;
    if (!beforeN) return soz.ePostaSonGun(tarih(dueDate));
    const first = addDays(dueDate, -beforeN);
    return first > today
      ? soz.ilkEPostaSabahi(tarih(first), tarih(dueDate))
      : soz.hatirlatmaAraligiBasladiIlk(tarih(dueDate));
  })();
  const repeatText = repeat === "none" ? null : repeatLabel(repeat, dueDate || today, eom ? `${(dueDate || today).slice(0, 8)}31` : dueDate, dil);

  const submit = () => {
    if (invalid) return;
    if (showBranch && !branchId) return void toast.error(cozHata(BRANCH_REQUIRED, dil)); // uyari-kodsuz: form
    start(async () => {
      const r = await saveReminder({
        id: reminder?.id ?? null,
        title,
        kind,
        amount: amt,
        dueDate,
        repeat,
        remindDaysBefore: Math.round(beforeN ?? 3),
        note: note || null,
        active: reminder?.active ?? true,
        endOfMonth: monthly && lastDay ? eom : false,
        branchId: branchId || undefined,
        // Yalnız seçildiyse ya da kaldırıldıysa (dokunulmadıysa kayıt değişmez)
        ...(roluTouched ? { muhtasarRolu: rolu } : {}),
      });
      if (!r.ok) return void toast.error(r.error);
      toast.success(reminder ? soz.guncellendi(title.trim()) : soz.eklendi(title.trim()), { description: soz.sonOdeme2(longDateTR(dueDate, dil), amt ? money(amt) : null) });
      onClose();
    });
  };

  return (
    <Sheet
      open
      onClose={onClose}
      onBack={onBack}
      size="lg"
      title={reminder ? soz.hatirlaticiyiDuzenle : initial.preset && !initial.ozel ? soz.yeniHatirlatici3(initial.preset) : soz.yeniHatirlatici2}
      description={reminder ? soz.tarihSiradakiOdemeGunudur : soz.tutariGirinGerekirseGunu}
      footerStart={
        reminder ? (
          <Button variant="ghost" className="text-bad hover:bg-bad-soft hover:text-bad max-sm:h-12" onClick={() => onDelete(reminder)} disabled={pending}>
            <Trash2 size={15} /> {soz.sil}
          </Button>
        ) : null
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} className={cn(SHEET_BTN, reminder && "max-sm:flex-none")}>
            {soz.vazgec}
          </Button>
          <Button type="submit" form={formId} disabled={pending || invalid} className={SHEET_BTN}>
            {pending ? soz.kaydediliyor : reminder ? soz.kaydet : soz.ekle}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label={soz.baslik} hint={!reminder && !initial.ozel && soz.baslikTurkceKalir ? soz.baslikTurkceKalir : undefined} className="sm:col-span-2" htmlFor={`${formId}-title`}>
          <Input
            id={`${formId}-title`}
            data-autofocus
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (!kindTouched) setKind(guessKind(e.target.value, dil) ?? "odeme");
            }}
            placeholder={soz.orKiraKdvInternet}
            maxLength={120}
            required
            enterKeyHint="next"
            className={BIG}
          />
        </Field>
        <Field label={soz.tutar} hint={amountError ? undefined : soz.bosBirakilabilir12500} error={amountError} htmlFor={`${formId}-amount`}>
          <div className="relative">
            <NumberInput
              id={`${formId}-amount`}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={soz.tutarOrnegi}
              enterKeyHint="done"
              aria-invalid={Boolean(amountError) || undefined}
              className={cn("pr-9", BIG)}
            />
            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-ink-mute">₺</span>
          </div>
        </Field>
        <Field label={soz.sonOdemeGunu} htmlFor={`${formId}-due`} hint={dueDate ? longDateTR(dueDate, dil) : undefined}>
          <Input id={`${formId}-due`} type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required className={BIG} />
        </Field>

        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <span className="text-[13px] font-medium text-ink-soft" id={`${formId}-repeat`}>
            {soz.tekrar}
          </span>
          <div role="radiogroup" aria-labelledby={`${formId}-repeat`} className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
            {REMINDER_REPEATS.map((r) => {
              const on = repeat === r.value;
              return (
                <button
                  key={r.value}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setRepeat(r.value)}
                  className={cn(
                    "h-11 cursor-pointer rounded-full px-2 text-[13px] font-medium ring-1 transition-colors ring-inset focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none sm:pointer-fine:h-10",
                    on ? "bg-ink text-on-solid ring-ink" : "bg-surface text-ink-mute ring-line-strong hover:text-ink",
                  )}
                >
                  {ortak.tekrar[r.value]}
                </button>
              );
            })}
          </div>
          {repeatText ? <p className="text-xs text-ink-mute">{soz.odendiIsaretleninceSiradakiTarihe(repeatText)}</p> : <p className="text-xs text-ink-mute">{soz.odendiIsaretleninceKapanir}</p>}
          {monthly && lastDay && !dueDate.endsWith("-31") ? (
            <div className="mt-1 flex items-center justify-between gap-3 rounded-card bg-panel px-3 py-1.5">
              <span className="text-[13px] text-ink-soft">{soz.herAyinSonGunu}</span>
              <Switch checked={endOfMonth} onChange={setEndOfMonth} label={soz.herAyinSonGunu2} />
            </div>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <span className="text-[13px] font-medium text-ink-soft" id={`${formId}-kind`}>
            {soz.tur}
          </span>
          <div role="radiogroup" aria-labelledby={`${formId}-kind`} className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            {REMINDER_KINDS.map((k) => {
              const on = kind === k.value;
              return (
                <button
                  key={k.value}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    setKind(k.value);
                    setKindTouched(true);
                  }}
                  className={cn(
                    "flex min-h-14 cursor-pointer flex-col items-center justify-center gap-1 rounded-card px-1 py-2 text-xs font-medium ring-1 transition-colors ring-inset focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none",
                    on ? "bg-panel text-ink ring-ink" : "bg-surface text-ink-mute ring-line-strong hover:text-ink",
                  )}
                >
                  <CategoryWell category={reminderCategory(k.value, k.value === kind ? title : "")} size="sm" />
                  <span className="text-center leading-4">{ortak.tur[k.value]}</span>
                </button>
              );
            })}
          </div>
        </div>

        {roluShown.asked ? (
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="text-[13px] font-medium text-ink-soft" id={`${formId}-muhtasar`}>
              {soz.muhtasar}
            </span>
            <div role="radiogroup" aria-labelledby={`${formId}-muhtasar`} className="grid grid-cols-3 gap-1.5">
              {MUHTASAR_ROLLERI.map((m) => {
                const on = roluShown.value === m.value;
                return (
                  <button
                    key={m.value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => {
                      setRolu(m.value);
                      setRoluTouched(true);
                    }}
                    className={cn(
                      "h-11 cursor-pointer rounded-full px-2 text-[13px] font-medium ring-1 transition-colors ring-inset focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none",
                      on ? (roluShown.suggested ? "bg-panel text-ink ring-ink" : "bg-ink text-on-solid ring-ink") : "bg-surface text-ink-mute ring-line-strong hover:text-ink",
                    )}
                  >
                    {ortak.rol[m.value]}
                  </button>
                );
              })}
            </div>
            <p className="text-xs leading-5 text-ink-mute">{roluShown.text}</p>
            {rolu !== null ? (
              <button
                type="button"
                onClick={() => {
                  setRolu(null);
                  setRoluTouched(true);
                }}
                className="-ml-1 min-h-11 cursor-pointer self-start rounded-full px-1 text-left text-xs font-medium text-ink-soft underline underline-offset-2 hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none"
              >
                {soz.secimiKaldirBasliktanBulunsun}
              </button>
            ) : null}
          </div>
        ) : null}

        <Field label={soz.kacGunOnceHaber} tip={soz.oGunEPosta} error={beforeError} htmlFor={`${formId}-before`}>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => step(-1)}
              aria-label={soz.birGunAzalt}
              className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-surface text-ink-mute ring-1 ring-line-strong ring-inset hover:text-ink sm:pointer-fine:size-9"
            >
              <Minus size={16} />
            </button>
            <div className="relative flex-1">
              <NumberInput
                id={`${formId}-before`}
                inputMode="numeric"
                value={before}
                onChange={(e) => setBefore(e.target.value)}
                aria-invalid={Boolean(beforeError) || undefined}
                className={cn("pr-10 text-center", BIG)}
              />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-ink-mute">{soz.gun(before.trim())}</span>
            </div>
            <button
              type="button"
              onClick={() => step(1)}
              aria-label={soz.birGunArtir}
              className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-surface text-ink-mute ring-1 ring-line-strong ring-inset hover:text-ink sm:pointer-fine:size-9"
            >
              <Plus size={16} />
            </button>
          </div>
        </Field>
        {showBranch ? (
          <Field label={soz.sube} hint={soz.subeninOdemelerIndeGorunur} htmlFor={`${formId}-branch`}>
            <Select id={`${formId}-branch`} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              {branchId === "" ? <option value="">{soz.subeyiSecin}</option> : null}
              {branches.noShared ? null : <option value={EXPENSE_SHARED}>{soz.isletmeGeneli}</option>}
              {branches.options.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field label={soz.not} hint={soz.istegeBagliEPostada} htmlFor={`${formId}-note`}>
          <Textarea id={`${formId}-note`} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} className="min-h-12" />
        </Field>
        {notice ? (
          <p className="flex items-start gap-2 rounded-card bg-panel px-3 py-2.5 text-[13px] leading-5 text-ink-soft sm:col-span-2" aria-live="polite">
            <BellRing size={15} className="mt-0.5 shrink-0 text-ink-mute" aria-hidden="true" />
            <span>{notice}</span>
          </p>
        ) : null}
      </form>
    </Sheet>
  );
}

function FixedSheet({ rows, today, onBack, onClose }: { rows: FixedRow[]; today: string; onBack: () => void; onClose: () => void }) {
  const dil = useDil();
  const soz = useMetin(odemelerMetin);
  const { money, monthLabel, tarih } = useBicim();
  const [pending, start] = useActionTransition();
  const [days, setDays] = useState<Record<number, string>>({});
  const [added, setAdded] = useState<Record<number, string>>({});
  const [q, setQ] = useState("");
  const usable = useMemo(() => rows.filter((r) => r.period !== "gunluk"), [rows]);
  const shown = usable.filter((f) => matches(`${f.name} ${f.section}`, q));
  // Varsayılan: gelecek ayın 1'i
  const defaultFirst = useMemo(() => {
    const [y, m] = today.split("-").map(Number);
    return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  }, [today]);
  // Bu ay biten giderin ilk ödemesi gelecek aya düşmez (sunucu reddeder): bugün
  const firstFor = (f: FixedRow) => (f.endMonth && f.endMonth < defaultFirst.slice(0, 7) ? today : defaultFirst);
  const add = (f: FixedRow) =>
    start(async () => {
      const r = await addFixedExpenseReminder(f.id, days[f.id] ?? firstFor(f));
      if (!r.ok) return void toast.error(r.error);
      setAdded((a) => ({ ...a, [f.id]: r.data.dueDate }));
      const what =
        r.data.amount === null && r.data.changesFrom
          ? soz.tutarYazilmadiItibariylaDonemi(monthLabel(r.data.changesFrom))
          : r.data.amount
            ? ` · ${money(r.data.amount)}${r.data.changesFrom ? soz.itibariylaGiderlerDekiYeni(monthLabel(r.data.changesFrom)) : ""}`
            : "";
      const ends = r.data.endMonth ? soz.giderAyindaBitiyorSonra(monthLabel(r.data.endMonth)) : "";
      toast.success(soz.eklendi2(f.name), { description: soz.ilkTarih(tarih(r.data.dueDate), what, ends) });
    });

  return (
    <Sheet
      open
      onClose={onClose}
      onBack={onBack}
      size="lg"
      title={soz.sabitGiderlerdenEkle}
      description={soz.ilkOdemeTarihiniSecin}
      footer={
        <Button variant="secondary" onClick={onClose} className={SHEET_BTN}>
          {soz.tamam}
        </Button>
      }
    >
      {usable.length === 0 ? (
        <EmptyState
          title={soz.sabitGiderYok}
          description={soz.onceGiderlerMaaslarSabit}
          action={
            <Link href="/panel/giderler" className="inline-flex h-11 items-center text-sm font-medium text-ink underline">
              {soz.sabitGiderlereGit}
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {usable.length > 6 ? (
            <div className="flex items-center gap-3">
              <SearchField value={q} onChange={setQ} placeholder={soz.sabitGiderAra} shortcut={false} className="flex-1 sm:max-w-72" />
              <span className="text-[13px] whitespace-nowrap text-ink-mute tabular" aria-live="polite">
                {shown.length === usable.length ? soz.gider(usable.length) : `${shown.length} / ${usable.length}`}
              </span>
            </div>
          ) : null}
          {shown.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-card bg-panel px-4 py-3 text-[13px] text-ink-mute">
              <span className="min-w-0 break-words">{soz.icinSabitGiderYok(q.trim())}</span>
              <Button variant="secondary" size="sm" onClick={() => setQ("")}>
                {soz.aramayiTemizle}
              </Button>
            </div>
          ) : (
            <ul className="space-y-2">
              {shown.map((f) => {
                const category = reminderCategory(f.section === "kira" ? "kira" : f.section === "personel" ? "maas" : "odeme", f.name);
                return (
                  <li key={f.id} className="flex flex-col gap-3 rounded-card bg-panel p-3 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <CategoryWell category={category} size="md" />
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[15px] font-semibold text-ink">
                          <span className="min-w-0 break-words">{f.name}</span>
                          {f.branchName ? <Badge tone="blue">{f.branchName}</Badge> : null}
                          {f.listede && !added[f.id] ? <Badge tone="gray">{soz.listedeVar}</Badge> : null}
                        </p>
                        <p className="text-[13px] text-ink-mute tabular">
                          {fixedReminderText({ amount: f.amount, period: f.basePeriod, section: f.section, vatRate: f.vatRate, withholdingRate: f.withholdingRate }, f.versions, (days[f.id] ?? firstFor(f)).slice(0, 7), dil)}
                          {f.endMonth ? soz.ayindaBitiyor(monthLabel(f.endMonth)) : ""}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-end gap-2 sm:shrink-0 sm:items-center">
                      <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-ink-mute sm:flex-none sm:flex-row sm:items-center sm:gap-2">
                        <span className="shrink-0">{soz.ilkOdeme}</span>
                        <Input
                          type="date"
                          className="min-w-0 max-sm:h-11 sm:w-40"
                          value={days[f.id] ?? firstFor(f)}
                          disabled={Boolean(added[f.id])}
                          onChange={(e) => setDays((d) => ({ ...d, [f.id]: e.target.value }))}
                          aria-label={soz.ilkOdemeTarihi(f.name)}
                        />
                      </label>
                      {added[f.id] ? (
                        <span className="inline-flex h-11 min-w-[5.5rem] items-center gap-1 text-[13px] font-medium text-good sm:h-9">
                          <Check size={14} aria-hidden="true" /> {soz.eklendi3}
                        </span>
                      ) : (
                        <Button
                          variant={f.listede ? "secondary" : "primary"}
                          disabled={pending || !(days[f.id] ?? firstFor(f))}
                          onClick={() => add(f)}
                          className="max-sm:h-11"
                        >
                          <Plus size={14} /> {f.listede ? soz.yineEkle : soz.ekle}
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </Sheet>
  );
}

/** Ödenmemiş faturanın vadesi */
export function DueDateSheet({ item, onClose }: { item: { sourceId: number; title: string; amount: number | null; dueDate: string }; onClose: () => void }) {
  const soz = useMetin(odemelerMetin);
  const { money, tarih } = useBicim();
  const formId = useId();
  const [pending, start] = useActionTransition();
  const [date, setDate] = useState(item.dueDate);
  return (
    <Sheet
      open
      onClose={onClose}
      size="sm"
      title={soz.faturaVadesi}
      description={`${item.title}${item.amount !== null ? ` · ${money(item.amount)}` : ""}`}
      footerStart={
        <Button
          variant="ghost"
          disabled={pending}
          className="max-sm:h-12"
          onClick={() =>
            start(async () => {
              const r = await setInvoiceDueDate(item.sourceId, null);
              if (!r.ok) return void toast.error(r.error);
              toast.success(soz.vadeKaldirildiTahminiVade);
              onClose();
            })
          }
        >
          {soz.vadeyiKaldir}
        </Button>
      }
      footer={
        <Button type="submit" form={formId} disabled={pending || !date} className={SHEET_BTN}>
          {soz.kaydet}
        </Button>
      }
    >
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault();
          if (!date) return;
          start(async () => {
            const r = await setInvoiceDueDate(item.sourceId, date);
            if (!r.ok) return void toast.error(r.error);
            toast.success(soz.vadeOlarakKaydedildi(tarih(date)));
            onClose();
          });
        }}
      >
        <Field label={soz.sonOdemeGunu} htmlFor={`${formId}-date`} hint={soz.vadesiOlmayanFaturalardaVade}>
          <Input id={`${formId}-date`} data-autofocus type="date" value={date} onChange={(e) => setDate(e.target.value)} className={BIG} />
        </Field>
      </form>
    </Sheet>
  );
}
