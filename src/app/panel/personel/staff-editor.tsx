"use client";

import { CalendarClock, ChevronDown, CirclePause, CirclePlay, Pencil, Plus, RotateCcw, Save, Trash2, Undo2, Users, Wallet } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";

import { tryAction } from "@/components/ui/action-error";
import { useCalmMotion } from "@/components/ui/motion";
import { EASE_OUT, SPRING_PRESS } from "@/components/akmanos/lib/motion-ease";
import { SERIES } from "@/components/charts";
import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { Button, buttonClass, IconButton } from "@/components/ui/button";
import { Card, CardFooter, CardHeader, Well } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { FilterBar, matches, SearchField, useQueryText } from "@/components/ui/filters";
import { Checkbox, Field, Input, NumberInput, Select } from "@/components/ui/form";
import { Avatar } from "@/components/ui/icon-tile";
import { EmptyState, InfoTip } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { Table, TableWrap, TD, TFootRow, TH, THead, TR } from "@/components/ui/table";
import type { LegalSlipInput } from "@/lib/bordro/payroll";
import { BRANCH_REQUIRED } from "@/lib/branches";
import { shiftMonth, staffCost, type RangeStatus, type StaffCost, type StaffHistoryEntry } from "@/lib/calc/engine";
import { extrasLookLikeMealCard, type StaffWarning } from "@/lib/calc/personnel";
import type { Settings, Staff, StaffKind } from "@/lib/calc/types";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { cozHata } from "@/lib/dil/hata";
import { belirsizMi, sayiYa } from "@/lib/dil/ortak-bicim";
import { belirsizSozu } from "@/lib/dil/sayi-metin";
import { taslakSayisi } from "@/lib/dil/taslak-sayi";
import { linkValue, parseLinkValue, type StaffLinkOptions } from "@/lib/staff-link";
import { ANA_PARA_BICIMI } from "@/lib/para";
import { fromMonthText, sgkOffLegal, sgkOffLegalText, sgkRateMonths, unionClosedMonths } from "@/lib/month-settings";
import { cn } from "@/lib/utils";
import { deleteStaffVersion, endStaff, saveStaff, saveStaffRates } from "@/server/actions/costs";

import { defaultEffective, EffectivePicker, type Effective, type EffectiveMonths } from "../ayarlar/effective-picker";
import { pinSection } from "../ayarlar/pin-scroll";
import { CountUp, HeadIcon, ShareBreakdown } from "../giderler/expenses-client";
import { amountChangeText, choiceValue, entryAt, rangeText, spanText, startText, type EffectText, type MonthChoice } from "../giderler/history-text";
import { Disclosure, EffectNote, HistoryList, MonthChoiceField, RangeBadge, ResumeDialog, StopDialog } from "../giderler/history-ui";
import { personelMetin } from "./personel-metin";
import { checkRates, oranlariCevir, RATE_KEYS, ratesChanged, toRateTexts, type RateKey, type Rates, type RateTexts } from "./rates";

/** Liste satırı: maaş bu aya (ayrılmışsa son ayına, başlamadıysa ilk ayına) göre; geçmiş ve silme izni ile */
export type StaffRow = {
  id: number;
  name: string;
  netSalary: number;
  extras: number;
  /** Yemek kartı (Faz 5): Ayarlar'daki günlük tutar × gün, brütleştirilmez */
  mealCard: boolean;
  /** Tam zamanlı ya da part-time (günlük ücret × Vardiya'da çağrıldığı gün) */
  kind: StaffKind;
  dailyWage: number;
  /** Vardiya / hesap bağlantısı: panel hesabı ya da hesabı olmayan Vardiya adı ("n:<ad>") */
  userId: number | null;
  personRef: string | null;
  /** Part-time: gösterilen ayda Vardiya'da çağrıldığı gün (bağlantısızsa null) */
  calledDays: number | null;
  /**
   * Hesap kuralı sürümü 3 ayında tam zamanlı kişinin bordro bağlamı (model.legalInputOf): brüt ve maliyet yasal bordrodan,
   * Gelir-gider'le aynı işlevle (staffCost › legal). Sürüm 1/2 ayda ve part-time'da null (Maaşlar'daki SGK oranlarıyla)
   */
  legal: LegalSlipInput | null;
  /**
   * Gösterilen ayda AsilPOS'ta çalıştığı gün (LM-4b): ayın her sayılan AsilPOS günü çalışan listesini taşıyorsa (süren ayda
   * bugüne kadar). Yalnız bilgi; bilinmiyorsa null
   */
  asilposDays: number | null;
  /** Yemek kartının AsilPOS günü (yalnız biten ay; tam zamanlıda yemek kartı bu günle). Süren ayda ve bilinmiyorsa null */
  asilposMealDays: number | null;
  /** Ayın AsilPOS günleri çalışanlarıyla geliyor ama kişi hiçbir günde yok (bağlı değil ya da eski satıra bağlı) */
  asilposUnseen: boolean;
  startMonth: string | null;
  endMonth: string | null;
  status: RangeStatus;
  inRangeNow: boolean;
  valueMonth: string;
  history: StaffHistoryEntry[];
  /** Silinemiyorsa nedeni (kapanmış bir ayın maaş hesabına girdi); null = silinebilir */
  deleteBlocker: string | null;
  /** Çalıştığı şube (docs/SUBE.md): maaşı o şubenin gideri */
  branchId: string;
  /** Listede gösterilecek şube adı: birden çok açık şube varken; yoksa null */
  branchName: string | null;
};

/** Şube seçimi: açık fiziksel şubeler (bir taneyse seçim çizilmez) ve yeni kişinin varsayılanı (seçili şube) */
/** Şube seçenekleri; `fallback` yeni kişinin şubesi ("" = "Tümü"de birden çok şube açık: form şubeyi sorar) */
export type StaffBranches = { options: { id: string; name: string }[]; fallback: string };

type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

const RATE_FIELDS = (soz: typeof personelMetin.tr): { key: RateKey; label: string; hint?: string }[] => [
  { key: "isciSgk", label: soz.isciSgkPrimi, hint: soz.bruttenKesilir },
  { key: "isciIssizlik", label: soz.isciIssizlik },
  { key: "isverenSgk", label: soz.isverenSgk, hint: soz.gelirGiderVeMaaslar },
  { key: "isverenIssizlik", label: soz.isverenIssizlik },
];

/** Boş alan 0 sayılır; yazılmış ama sayı olmayan metin geçersizdir */
/** SGK oranları bölümünün çapası: ⌘K'daki "SGK oranı" kaydı buraya iner */
const RATES_ANCHOR = "sgk-oranlari";

const parseOrZero = (text: string, dil: Dil = "tr") => (text.trim() === "" ? 0 : sayiYa(bicim(dil).tutarOku(text)));
const invalidAmount = (text: string, dil: Dil = "tr") => {
  const v = parseOrZero(text, dil);
  return v === null || v < 0;
};
/** Okunamayan tutarın iletisi: İngilizcede iki türlü okunan sayı ("1,5", "28.500") sorulur */
const amountError = (text: string, invalid: string, dil: Dil = "tr") => (belirsizMi(bicim(dil).tutarOku(text)) ? belirsizSozu(text, dil) : invalidAmount(text, dil) ? invalid : null);

/** "30.000 ₺ net" ya da "30.000 ₺ net + 2.000 ₺ ek" */
const salaryLabel = (net: number, extras: number, dil: Dil = "tr") => `${bicim(dil).tl(net)} net${extras ? personelMetin(dil).ek(bicim(dil).tl(extras)) : ""}`;

/** Maaşın etiketi türüyle: "30.000 ₺ net + yemek kartı", part-time "günlük 1.500 ₺ + 2.000 ₺ ek" (Faz 5) */
const payLabel = (kind: StaffKind, x: { netSalary: number; extras: number; mealCard: boolean; dailyWage: number }, dil: Dil = "tr") =>
  `${kind === "part_time" ? personelMetin(dil).gunluk(bicim(dil).tl(x.dailyWage), x.extras ? personelMetin(dil).ek(bicim(dil).tl(x.extras)) : "") : salaryLabel(x.netSalary, x.extras, dil)}${x.mealCard ? personelMetin(dil).yemekKarti : ""}`;

/** Satırın hesap girdisi (Staff): Maaşlar'daki hesap motorla aynı (staffCost) */
const staffOf = (x: Pick<StaffRow, "id" | "name" | "netSalary" | "extras" | "mealCard" | "kind" | "dailyWage" | "userId" | "personRef">): Staff => ({
  id: x.id,
  name: x.name,
  netSalary: x.netSalary,
  extras: x.extras,
  mealCard: x.mealCard,
  kind: x.kind,
  dailyWage: x.dailyWage,
  userId: x.userId,
  personRef: x.personRef,
  active: true,
});

/** Bağlantının iki yanı: "Ayşe Yılmaz · ayse@… (Marina)" ya da "Mert (Vardiya'da adıyla)" */
function linkLabel(value: string, links: StaffLinkOptions, branchName: (id: string | null) => string | null, dil: Dil = "tr"): string | null {
  const soz = personelMetin(dil);
  const { userId, personRef } = parseLinkValue(value);
  if (userId !== null) {
    const u = links.users.find((x) => x.id === userId);
    if (!u) return soz.panelHesabi(userId);
    const b = branchName(u.branchId);
    return `${u.name} · ${u.email}${b ? ` (${b})` : ""}${u.active ? "" : " · pasif"}`;
  }
  if (personRef !== null) {
    const n = links.names.find((x) => x.ref === personRef);
    return soz.vardiyaDaAdiylaHesabi(n?.name ?? personRef.slice(2));
  }
  return null;
}

/** Uzun sütun başlıkları iki satıra sarılır, alta hizalanır: tablo 1400px ekranda yatay kaydırmasız sığar */
const WRAP_HEAD = "align-bottom leading-5 whitespace-normal";
/** Az önce kaydedilen satırın kısa süreli vurgusu */
const FLASH = "bg-lime/20 hover:bg-lime/25";

function useFlash(): [number | null, (id: number) => void] {
  const [flash, setFlash] = useState<number | null>(null);
  useEffect(() => {
    if (flash === null) return;
    const t = setTimeout(() => setFlash(null), 3000);
    return () => clearTimeout(t);
  }, [flash]);
  return [flash, setFlash];
}

/** Satırın altındaki açıklamalar: "Kasım 2026 itibarıyla 32.000 ₺ net", "Ekim 2026 itibarıyla · önce 30.000 ₺ net" */
function ChangeLines({ row, className }: { row: StaffRow; className?: string }) {
  const dil = useDil();
  const soz = useMetin(personelMetin);
  const { monthLabel } = useBicim();
  const { entry, prev } = entryAt(row.history, row.valueMonth);
  const since = entry?.versionId && prev ? soz.itibariylaOnce(monthLabel(entry.fromMonth!), payLabel(row.kind, prev, dil)) : null;
  const up = row.history.find((h) => h.versionId !== null && h.fromMonth! > row.valueMonth && (!row.endMonth || h.fromMonth! <= row.endMonth));
  const next = up ? soz.itibariyla(monthLabel(up.fromMonth!), payLabel(row.kind, up, dil)) : null;
  if (!since && !next) return null;
  return (
    <span className={cn("block space-y-0.5 text-xs leading-5 font-normal text-ink-mute", className)}>
      {next ? (
        <span className="flex items-center gap-1 text-ink-soft">
          <CalendarClock size={12} className="shrink-0" aria-hidden="true" />
          {next}
        </span>
      ) : null}
      {since ? <span className="block">{since}</span> : null}
    </span>
  );
}

type Undo = { row: StaffRow; versionId: number; fromMonth: string; label: string; back: string };

export function StaffEditor({
  staff,
  rates,
  settings,
  currentMonth,
  closed,
  sgkSettled,
  months,
  branches,
  links,
  warnings,
  effectiveMonths,
  ratesByMonth = {},
  sgkLegal,
  payrollNotices = [],
  legalMonths = {},
  legalRates = null,
  legalNew = null,
  oranlarKilitli = false,
}: {
  staff: StaffRow[];
  rates: Rates;
  settings: Settings;
  /** "Bu ay" (YYYY-MM, Türkiye saati) */
  currentMonth: string;
  /** Hesabı olan kapanmış aylar */
  closed: string[];
  /** İşletme genelinin hesabı oturmuş ayları (şube seçiliyken de; history-text.ts sgkSettledMonths). SGK uyarısı ve cümlesi bunu okur */
  sgkSettled: string[];
  /** "Hangi aydan itibaren?" listesindeki aylar */
  months: string[];
  branches: StaffBranches;
  /** Vardiya / hesap seçicisinin seçenekleri (Faz 5) */
  links: StaffLinkOptions;
  /** Bu ayın personel uyarıları (çift sayım, bağlantısız part-time; src/lib/calc/personnel.ts) */
  warnings: StaffWarning[];
  /** SGK oranlarının "hangi aydan" seçicisinin ayları (ay bazlı ayarlar, docs/AYARLAR.md) */
  effectiveMonths: EffectiveMonths;
  /**
   * Seçilebilir ayların kayıtlı SGK oranları: alanlar seçilen ayın oranını gösterir ve yeni oran onunla karşılaştırılır
   * (ör. Aralık %19,75 iken Kasım'a %19,75 yazılabilsin; docs/AYARLAR.md)
   */
  ratesByMonth?: Record<string, Rates>;
  /** Yılın yasal işveren SGK oranı (bordro kuralı, indirimli) ve indirimsiz oranı: açıklama satırı */
  sgkLegal: { year: number; rate: number; full: number };
  /** Bordro kurallarının "henüz girilmedi" uyarıları (src/lib/bordro/rules.ts pendingRulesNotice) */
  payrollNotices?: string[];
  /** SGK oranlarının seçilebilir aylarından hesap kuralı sürümü 3'te olanlar (personel maliyeti yasal bordrodan; oranlar salt okunur) */
  legalMonths?: Record<string, boolean>;
  /** Bu yılın bordro kuralındaki SGK oranları (sürüm 3 ayında alanların yerine gösterilir) */
  legalRates?: Rates | null;
  /** Bu ay sürüm 3'teyse yeni tam zamanlı kişinin bordro bağlamı (yıl içi matrah 0); değilse null */
  legalNew?: LegalSlipInput | null;
  /**
   * SGK oranları salt okunur: oranlar bütün Türk lirası şubelerinin, şubelerle sınırlı yönetici hepsini görmüyorsa
   * değiştiremez (docs/ROLLER.md; saveStaffRates de reddeder)
   */
  oranlarKilitli?: boolean;
}) {
  const dil = useDil();
  const soz = useMetin(personelMetin);
  const { monthLabel, pct, tl } = useBicim();
  const [eff, setEff] = useState<Effective>(() => defaultEffective(effectiveMonths));
  const reduce = useCalmMotion();
  const ratesId = useId();
  const [ratesAcik, setRatesOpen] = useState(false);
  const ratesOpen = ratesAcik && !oranlarKilitli;
  const savedRates = ratesByMonth[eff.month] ?? rates;
  // Ekranın kapalı ayları: hesabı oturmuş aylar (`closed`) ∪ dönem kapanışı (docs/AYARLAR.md §5). Açıklama satırı ve uyarı aynı listeyi okur
  const closedAll = unionClosedMonths(sgkSettled, effectiveMonths.closed);
  // Yasal orandan farklı, son kapalı aydan sonraki en eski açık ay (yalnız bu ay değil: açık geçen ay eski oranla kalmış olabilir).
  // Hesap kuralı sürümü 3 ayları sayılmaz: o aylarda oran kullanılmaz (bordro kuralından) ve alanlar salt okunurdur
  const sgkOff = sgkOffLegal(
    Object.fromEntries(Object.entries(ratesByMonth).map(([m, x]) => [m, x.isverenSgk])),
    sgkRateMonths(effectiveMonths.months, legalMonths),
    closedAll,
    sgkLegal.rate,
  );
  const [r, setR] = useState<RateTexts>(() => toRateTexts(savedRates, dil));
  const [ratesBusy, setRatesBusy] = useState(false);
  const [editing, setEditing] = useState<StaffRow | "new" | null>(null);
  const [stopping, setStopping] = useState<StaffRow | null>(null);
  const [resuming, setResuming] = useState<StaffRow | null>(null);
  const [deleting, setDeleting] = useState<StaffRow | null>(null);
  const [undoing, setUndoing] = useState<Undo | null>(null);
  const [pending, setPending] = useState(false);
  const [flash, setFlash] = useFlash();
  const [q, setQ] = useQueryText("ara");

  // Kayıtlı oranlar değişince (kayıttan sonra ya da başka ay seçilince) el değmemiş alanlar yeni ayın oranını alır
  const ratesKey = RATE_KEYS.map((k) => savedRates[k]).join("|");
  const [syncedRates, setSyncedRates] = useState({ key: ratesKey, texts: toRateTexts(savedRates, dil) });
  const cevriliyor = useYazimDili(dil, (yazildigi) => {
    setR((cur) => oranlariCevir(cur, yazildigi, dil));
    setSyncedRates((x) => ({ ...x, texts: oranlariCevir(x.texts, yazildigi, dil) }));
  });
  if (!cevriliyor && syncedRates.key !== ratesKey) {
    const next = toRateTexts(savedRates, dil);
    setSyncedRates({ key: ratesKey, texts: next });
    setR((cur) => Object.fromEntries(RATE_KEYS.map((k) => [k, cur[k] === syncedRates.texts[k] ? next[k] : cur[k]])) as RateTexts);
  }
  const check = checkRates(r, dil);
  const ratesDirty = ratesChanged(r, savedRates, dil);

  // ⌘K "SGK oranı" (/panel/personel#sgk-oranlari) bölümü açık getirir; aynı sayfada çapaya gelince de açılır (palet
  // aynı sayfada tarayıcının çapa gezinmesini kullanır, nav.ts samePageHash). Ayarlar'ın bölüm deseni
  // (ayarlar/section-card.tsx): kaydırma bölümün açılışı işlendikten sonra yapılır ve sayfa uzadıkça yeniden hizalanır;
  // kapalı bölümle sayfa kısa kalır, kaydırma alt sınırda kırpılırdı.
  const ratesRef = useRef<HTMLDivElement>(null);
  const [hashHits, setHashHits] = useState(0);
  useEffect(() => {
    const fromHash = () => {
      if (window.location.hash !== `#${RATES_ANCHOR}`) return;
      setRatesOpen(true);
      setHashHits((n) => n + 1);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);
  useEffect(() => {
    if (!hashHits || !ratesRef.current) return;
    return pinSection(ratesRef.current);
  }, [hashHits]);

  // Kaydedilmemiş oran varken sekmeyi kapatmadan önce tarayıcı sorsun
  useEffect(() => {
    if (!ratesDirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [ratesDirty]);

  // Hesap: yazılan oranlar geçerliyse onlarla (önizleme), değilse kayıtlı oranlarla
  const st: Settings = check.ok
    ? { ...settings, isciSgk: check.values.isciSgk!, isciIssizlik: check.values.isciIssizlik!, isverenSgk: check.values.isverenSgk!, isverenIssizlik: check.values.isverenIssizlik! }
    : settings;
  const costOf = (x: StaffRow) =>
    staffCost(staffOf(x), st, x.kind === "part_time" ? { calledDays: x.calledDays, asilposDays: x.asilposMealDays } : { asilposDays: x.asilposMealDays, legal: x.legal });
  // Sürüm 3 ayı (seçilen "hangi aydan" ayı): SGK oranları bordro kuralından, alanlar salt okunur
  const ratesLegal = legalMonths[eff.month] === true;
  const anyLegal = staff.some((x) => x.legal !== null);
  // Bu ay sürüm 3'te mi (sayfa yeni kişinin bordro bağlamını yalnız o zaman verir): özet ve oran cümleleri bu ayı anlatır
  const nowLegal = legalNew !== null;

  const live = staff.filter((x) => x.status !== "ended");
  const ended = staff.filter((x) => x.status === "ended");
  const now = live.filter((x) => x.inRangeNow);
  const nowCosts = now.map(costOf);
  const sum = (f: (c: StaffCost) => number) => nowCosts.reduce((a, c) => a + f(c), 0);
  const sums = {
    net: sum((c) => c.staff.netSalary),
    gross: sum((c) => c.gross),
    deductions: sum((c) => c.deductions),
    employerSgk: sum((c) => c.employerSgk),
    employerUnemployment: sum((c) => c.employerUnemployment),
    extras: sum((c) => c.staff.extras),
    mealCard: sum((c) => c.mealCard),
    dailyWages: sum((c) => c.dailyWages),
    total: sum((c) => c.total),
  };
  const visible = live.filter((x) => matches(x.name, q));
  const changes = staff
    .flatMap((x) => x.history.map((h, i) => ({ x, h, prev: x.history[i - 1] })).filter((c): c is { x: StaffRow; h: StaffHistoryEntry; prev: StaffHistoryEntry } => c.h.versionId !== null))
    .sort((a, b) => b.h.fromMonth!.localeCompare(a.h.fromMonth!) || a.x.name.localeCompare(b.x.name, "tr-TR"));
  const showSearch = live.length > 6 || q.trim() !== "";

  /**
   * Sunucu iletisini (hangi aydan itibaren, önceki aylar) bildirim olarak gösterir. Eylem atarsa (ağ kesildi, panel
   * güncellendi; E-51) bildirim çıkar, düğmeler bırakılır, pencere açık kalır. `maybeSaved`: eylem yeni kayıt açar;
   * yanıt yolda kaybolursa "Kaydedilemedi" denmez (kayıt yapılmış olabilir, ikinci dokunuş ikinci kişiyi yazar)
   */
  async function run<T extends { message?: string | null }>(p: Promise<ActionResult<T>>, fallback: string, maybeSaved = false): Promise<T | null> {
    setPending(true);
    const res = await tryAction(() => p, { maybeSaved });
    setPending(false);
    if (!res) return null;
    if (!res.ok) {
      toast.error(res.error);
      return null;
    }
    toast.success(res.data.message ?? fallback);
    return res.data;
  }

  /** Diğer kişiler olduğu gibi gider (sıra korunur; gösterilen ayın değeri gider, hiçbir ay değişmez) */
  const unchanged = (except?: number) =>
    staff
      .filter((x) => x.id !== except)
      .map((x) => ({ id: x.id, name: x.name, netSalary: x.netSalary, extras: x.extras, mealCard: x.mealCard, dailyWage: x.dailyWage, effectiveFrom: x.valueMonth }));

  async function stop(x: StaffRow, lastMonth: string) {
    const done = await run(endStaff(x.id, lastMonth), soz.durduruldu(x.name));
    if (done) setFlash(x.id);
    return !!done;
  }

  async function resume(x: StaffRow, fromMonth: string, mode: "clear" | "copy") {
    if (mode === "clear") {
      const done = await run(endStaff(x.id, null), soz.devamEdiyor(x.name));
      if (done) setFlash(x.id);
      return !!done;
    }
    // Arada kapanmış aylar var: o ayları değiştirmemek için seçilen aydan itibaren yeni kayıt açılır
    const done = await run(
      // Yeni kayıt Vardiya'ya kendiliğinden bağlanmaz (bağlantı yeniden seçilir; eski satır kendi aylarıyla bağlı kalır)
      saveStaff([
        ...unchanged(),
        { id: null, name: x.name, netSalary: x.netSalary, extras: x.extras, mealCard: x.mealCard, kind: x.kind, dailyWage: x.dailyWage, effectiveFrom: fromMonth, branchId: x.branchId },
      ]),
      soz.itibariylaDevamEdiyor(x.name, monthLabel(fromMonth)),
      true,
    );
    const created = done?.changes.find((c) => !staff.some((s) => s.id === c.id));
    if (created) setFlash(created.id);
    return !!done;
  }

  async function unstop(x: StaffRow) {
    const done = await run(endStaff(x.id, null), soz.bitisAyiKaldirildi(x.name));
    if (done) setFlash(x.id);
  }

  async function confirmDelete() {
    if (!deleting) return;
    setPending(true);
    const res = await tryAction(() => saveStaff([], [deleting.id]));
    setPending(false);
    if (!res) return;
    // Sunucu son sözü söyler: kapanmış bir ayın maaş hesabına girmişse silmez, nedenini yazar
    if (!res.ok) return toast.error(res.error);
    toast.success(soz.silindi(deleting.name));
    setDeleting(null);
    setEditing(null);
  }

  function askUndo(x: StaffRow, versionId: number) {
    const i = x.history.findIndex((h) => h.versionId === versionId);
    const h = x.history[i];
    const prev = x.history[i - 1];
    if (!h || !prev) return;
    setUndoing({ row: x, versionId, fromMonth: h.fromMonth!, label: payLabel(x.kind, h, dil), back: payLabel(x.kind, prev, dil) });
  }

  async function confirmUndo() {
    if (!undoing) return;
    const done = await run(deleteStaffVersion(undoing.versionId), soz.degisiklikGeriAlindi);
    if (!done) return;
    setFlash(undoing.row.id);
    setUndoing(null);
  }

  function discardRates() {
    setR(toRateTexts(savedRates, dil));
    toast(soz.oranDegisiklikleriGeriAlindi);
  }

  async function saveRates() {
    if (!check.ok) {
      setRatesOpen(true);
      return toast.error(check.formError ?? Object.values(check.errors)[0] ?? soz.oranlariKontrolEdin); // uyari-kodsuz: form
    }
    setRatesBusy(true);
    const res = await tryAction(() =>
      saveStaffRates(
        {
          isciSgk: check.values.isciSgk!,
          isciIssizlik: check.values.isciIssizlik!,
          isverenSgk: check.values.isverenSgk!,
          isverenIssizlik: check.values.isverenIssizlik!,
        },
        eff,
      ),
    );
    setRatesBusy(false);
    if (!res) return;
    if (!res.ok) return toast.error(res.error);
    if (!res.data.changes.length) return void toast(soz.degisiklikYok, { description: soz.oranlarIcinZatenBu(fromMonthText(eff.month, dil)) });
    toast.success(soz.sgkOranlariKaydedildi, { description: res.data.changes.join(" · ") });
  }

  const rateSummary = soz.isciIsveren(pct(rates.isciSgk, 2), pct(rates.isciIssizlik, 2), pct(rates.isverenSgk, 2), pct(rates.isverenIssizlik, 2));
  const addButton = (
    <Button size="sm" onClick={() => setEditing("new")}>
      <Plus size={16} /> {soz.personelEkle}
    </Button>
  );

  /** Satır eylemleri: düzenle, durdur / durdurmayı kaldır, (izin varsa) sil */
  const rowActions = (x: StaffRow) => (
    <div className="flex justify-end gap-1.5">
      <IconButton label={soz.duzenle(x.name)} onClick={() => setEditing(x)}>
        <Pencil size={15} />
      </IconButton>
      {x.status === "active" ? (
        x.endMonth ? (
          <IconButton label={soz.durdurmayiKaldirDevamEttir(x.name)} onClick={() => void unstop(x)} disabled={pending}>
            <CirclePlay size={15} />
          </IconButton>
        ) : (
          <IconButton label={soz.durdurAyrildi(x.name)} onClick={() => setStopping(x)}>
            <CirclePause size={15} />
          </IconButton>
        )
      ) : null}
      {!x.deleteBlocker ? (
        <IconButton label={soz.sil(x.name)} tone="danger" onClick={() => setDeleting(x)}>
          <Trash2 size={15} />
        </IconButton>
      ) : null}
    </div>
  );

  return (
    <div className={cn("space-y-6", ratesDirty && "pb-4")}>
      {/* Bu ayın personel uyarıları (Faz 5): yemek kartı + Personel yemeği, ekte yemek kartı, part-time çift sayım ve Vardiya
          bağlantısı. Tutarlar kendiliğinden değişmez */}
      {payrollNotices.map((n) => (
        <Notice key={n} tone="warn" size="sm" title={soz.bordroKuraliEksik}>
          {soz.nakitPlanininMaasVe(n)}
        </Notice>
      ))}
      {warnings.length ? (
        <div className="space-y-2">
          {warnings.map((w) => (
            <Notice key={w.kind} tone={w.level === "warning" ? "warn" : "neutral"} size="sm" title={w.title}>
              {w.detail}
            </Notice>
          ))}
        </div>
      ) : null}
      {/* Asıl cevap: bu ayın işveren maliyeti ve nereye gittiği */}
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <HeadIcon>
                <Wallet />
              </HeadIcon>
              <h2 className="text-base font-semibold tracking-tight text-ink">{soz.toplamIsverenMaliyeti(monthLabel(currentMonth))}</h2>
              <InfoTip text={soz.sabitGiderlerVeGelir} />
            </div>
            <p className="mt-4 text-3xl font-semibold tracking-tight text-ink tabular sm:text-4xl">
              {/* Maaşlar Türk lirasıyla (para birimine bağlı ekran; Sabit giderler'in sayacı sayfanın para birimini alır) */}
              <CountUp value={sums.total} birim={ANA_PARA_BICIMI.birim} />
            </p>
            <p className="mt-1 text-[13px] text-ink-mute">
              {soz.kisiAylik(now.length, ratesDirty && check.ok ? soz.kaydedilmemisOranlarla : "")}
            </p>
          </div>

          <Well className="grid w-full grid-cols-2 gap-x-6 gap-y-1 p-3.5 sm:w-auto">
            <div className="min-w-0">
              <p className="text-[13px] text-ink-mute">{soz.tahminiBrut}</p>
              <p className="text-lg font-semibold text-ink tabular">{tl(sums.gross)}</p>
              <p className="text-xs leading-5 text-ink-mute">{soz.netIsciKesintileri}</p>
            </div>
            <div className="min-w-0">
              <p className="text-[13px] text-ink-mute">{soz.isverenSgkIssizlik}</p>
              <p className="text-lg font-semibold text-ink tabular">{tl(sums.employerSgk + sums.employerUnemployment)}</p>
              <p className="text-xs leading-5 text-ink-mute">{soz.brutUzerinden}</p>
            </div>
          </Well>
        </div>

        <ShareBreakdown
          className="mt-6"
          total={sums.total}
          birim={ANA_PARA_BICIMI.birim}
          legendClassName="sm:grid-cols-3 lg:grid-cols-5"
          segments={[
            { key: "net", label: soz.netMaaslar, value: sums.net, color: "var(--foreground)", note: soz.personelinElineGecen },
            { key: "deductions", label: soz.isciKesintileri, value: sums.deductions, color: "var(--chart-muted)", note: nowLegal ? soz.sgkIssizlikGelirVe : anyLegal ? soz.sgkIssizlikSurum3 : soz.sgkIssizlikBrutten },
            { key: "employerSgk", label: soz.isverenSgk2, value: sums.employerSgk, color: SERIES[1] },
            { key: "employerUnemployment", label: soz.isverenIssizlik2, value: sums.employerUnemployment, color: SERIES[0] },
            { key: "extras", label: soz.yolPrim, value: sums.extras, color: SERIES[2] },
            // Yemek kartı ve part-time (Faz 5) yalnız varsa
            ...(sums.mealCard > 0 ? [{ key: "mealCard", label: soz.yemekKarti2, value: sums.mealCard, color: "var(--viz-4)", note: soz.brutlestirilmez }] : []),
            ...(sums.dailyWages > 0 ? [{ key: "dailyWages", label: soz.partTimeGunlukUcret, value: sums.dailyWages, color: "var(--viz-3)", note: soz.vardiyaDakiGunler }] : []),
          ]}
        />
      </Card>

      <Card>
        <CardHeader
          icon={<Users />}
          title={soz.personelMaliyeti}
          description={
            <>
              {soz.satiraTiklayincaDuzenlenir(" ", anyLegal
                ? soz.hesapKuraliSurumu3
                : soz.brutNet1Isci, " ")}
              <InfoTip
                text={
                  anyLegal
                    ? soz.yasalBordroYilinKural
                    : soz.asgariUcretIstisnasiNedeniyle
                }
              />
            </>
          }
          meta={
            <>
              <span>{soz.buAyKisi(now.length)}</span>
              {live.length > now.length ? <span className="text-ink-quiet">{soz.baslayacak(live.length - now.length)}</span> : null}
              {ended.length ? <span className="text-ink-quiet">{soz.ayrilan(ended.length)}</span> : null}
            </>
          }
          actions={addButton}
        />

        {showSearch ? (
          <div className="px-5 pb-3">
            <FilterBar active={q.trim() !== ""} onClear={() => setQ("")} shown={visible.length} total={live.length} unit={soz.kisi(live.length)}>
              <SearchField value={q} onChange={setQ} placeholder={soz.personelAra} className="w-full sm:w-56" />
            </FilterBar>
          </div>
        ) : null}

        {!live.length ? (
          <EmptyState
            icon={<Users />}
            title={soz.personelYok}
            description={soz.personelEkleyipNetMaasi}
            action={addButton}
          />
        ) : !visible.length ? (
          <EmptyState
            title={soz.buAramayaUyanPersonel}
            description={soz.aramayiKisaltinAyrilanPersonel}
            action={
              <Button size="sm" variant="secondary" onClick={() => setQ("")}>
                {soz.aramayiTemizle}
              </Button>
            }
          />
        ) : (
          <>
            {/*
              Geniş ekran: tablo (ilk sütun yatay kaydırmada sabit). xl altında kartlar: tablo 852px, 768px tablette ve
              kenar çubuğu açılan 1024px'te sığmıyor; Durum ve düzenle / durdur düğmeleri yana kayıp gizleniyordu.
            */}
            <TableWrap className="max-xl:hidden">
              <Table>
                <THead>
                  <tr>
                    <TH sticky className="align-bottom">
                      {soz.personel}
                    </TH>
                    <TH numeric className={WRAP_HEAD}>
                      {soz.netMaas}
                    </TH>
                    <TH numeric className={WRAP_HEAD}>
                      {soz.tahminiBrut}
                    </TH>
                    <TH numeric className={WRAP_HEAD}>
                      {soz.isciKesintileri}
                    </TH>
                    <TH numeric className={WRAP_HEAD}>
                      <span className="inline-flex items-end gap-1">
                        <span>{soz.isverenSgkIssizlik}</span>
                        <InfoTip text={soz.brutUzerindenIsverenSgk} className="mb-0.5" />
                      </span>
                    </TH>
                    <TH numeric className={WRAP_HEAD}>
                      <span className="inline-flex items-end gap-1">
                        <span>{soz.yemekYolPrim}</span>
                        <InfoTip text={soz.yolParasiPrimGibi} className="mb-0.5" />
                      </span>
                    </TH>
                    <TH numeric className={WRAP_HEAD}>
                      <span className="inline-flex items-end gap-1">
                        <span>{soz.yemekKarti2}</span>
                        <InfoTip text={soz.isaretliKisideGunlukGun(tl(settings.mealCardDaily), settings.mealCardDays)} className="mb-0.5" />
                      </span>
                    </TH>
                    <TH numeric className={WRAP_HEAD}>
                      {soz.isverenMaliyeti}
                    </TH>
                    <TH className="align-bottom">{soz.durum}</TH>
                    <TH>
                      <span className="sr-only">{soz.eylemler}</span>
                    </TH>
                  </tr>
                </THead>
                <tbody>
                  {visible.map((x) => {
                    const c = costOf(x);
                    const dim = !x.inRangeNow && "opacity-60";
                    return (
                      <TR key={x.id} className={cn("cursor-pointer", x.id === flash && FLASH)} onClick={() => setEditing(x)}>
                        <TD sticky>
                          <div className="flex items-center gap-2.5">
                            <Avatar name={x.name || soz.personel} className={cn(dim)} />
                            <span className={cn("min-w-0 font-medium", dim)}>
                              {x.name}
                              {x.branchName ? <span className="block text-xs font-normal text-ink-mute">{x.branchName}</span> : null}
                              {x.asilposDays !== null ? (
                                <span className="block text-xs font-normal text-ink-mute">
                                  {soz.asilposTaCalistigiGun(x.asilposDays, x.asilposMealDays === null && x.kind !== "part_time" ? soz.buguneKadar : "")}
                                </span>
                              ) : x.asilposUnseen ? (
                                <span className="block text-xs font-normal text-warn-ink">{soz.asilposTaBuAy}</span>
                              ) : null}
                              <ChangeLines row={x} className="mt-0.5" />
                            </span>
                          </div>
                        </TD>
                        <TD numeric className={cn("font-medium", dim)}>
                          {x.kind === "part_time" ? (
                            <>
                              <span className="font-normal text-ink-mute">{soz.gunluk2} </span>
                              {tl(x.dailyWage)}
                              <span className="block text-xs font-normal text-ink-mute">
                                {c.calledDays === null ? soz.vardiyaBagliDegil : soz.gun(c.calledDays, tl(c.dailyWages))}
                              </span>
                            </>
                          ) : (
                            tl(x.netSalary)
                          )}
                        </TD>
                        <TD numeric className={cn(dim)}>
                          {tl(c.gross)}
                        </TD>
                        <TD numeric className={cn("text-ink-soft", dim)}>
                          {tl(c.deductions)}
                        </TD>
                        <TD numeric className={cn("text-ink-soft", dim)}>
                          {tl(c.employerSgk + c.employerUnemployment)}
                          <span className="block text-xs text-ink-mute">
                            <span className="sr-only">{soz.sgk} </span>
                            {tl(c.employerSgk)} + <span className="sr-only">{soz.issizlik} </span>
                            {tl(c.employerUnemployment)}
                          </span>
                        </TD>
                        <TD numeric className={cn("text-ink-soft", dim)}>
                          {tl(x.extras)}
                        </TD>
                        <TD numeric className={cn("text-ink-soft", dim)}>
                          {x.mealCard ? tl(c.mealCard) : <span className="text-ink-quiet">—</span>}
                          {x.mealCard ? (
                            <span className="block text-xs text-ink-mute">
                              {soz.gun2(c.mealDays, x.kind !== "part_time" && c.asilposDays !== null ? " · AsilPOS" : "")}
                            </span>
                          ) : null}
                        </TD>
                        <TD numeric className={cn("font-semibold", dim)}>
                          {tl(c.total)}
                        </TD>
                        <TD>
                          <RangeBadge status={x.status} range={x} currentMonth={currentMonth} />
                        </TD>
                        <TD onClick={(e) => e.stopPropagation()}>{rowActions(x)}</TD>
                      </TR>
                    );
                  })}
                </tbody>
                <tfoot>
                  <TFootRow>
                    <TD sticky className="whitespace-nowrap">
                      {soz.toplam} <span className="font-normal text-ink-mute">{soz.buAy}</span>
                    </TD>
                    <TD numeric>{tl(sums.net)}</TD>
                    <TD numeric>{tl(sums.gross)}</TD>
                    <TD numeric>{tl(sums.deductions)}</TD>
                    <TD numeric>
                      {tl(sums.employerSgk + sums.employerUnemployment)}
                      <span className="block text-xs font-normal text-ink-mute">
                        {tl(sums.employerSgk)} + {tl(sums.employerUnemployment)}
                      </span>
                    </TD>
                    <TD numeric>{tl(sums.extras)}</TD>
                    <TD numeric>{tl(sums.mealCard)}</TD>
                    <TD numeric>{tl(sums.total)}</TD>
                    <TD colSpan={2} className="text-[13px] font-normal text-ink-mute">
                      {live.length > now.length ? soz.baslamayanlarDahilDegil : null}
                    </TD>
                  </TFootRow>
                </tfoot>
              </Table>
            </TableWrap>

            {/* Telefon ve tablet: her kişi bir kart; tablodaki bütün değerler, altta durum ve eylemler */}
            <ul className="divide-y divide-line border-t border-line xl:hidden">
              {visible.map((x) => {
                const c = costOf(x);
                return (
                  <li key={x.id} className={cn("space-y-2 px-5 py-4 transition-colors", x.id === flash && FLASH)}>
                    <button type="button" onClick={() => setEditing(x)} className={cn("flex min-h-11 w-full cursor-pointer items-start gap-2.5 text-left", !x.inRangeNow && "opacity-60")}>
                      <Avatar name={x.name || soz.personel} />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium break-words text-ink">{x.name}</span>
                        <span className="block text-xs text-ink-mute tabular">
                          {x.branchName ? `${x.branchName} · ` : ""}
                          {payLabel(x.kind, x, dil)}
                        </span>
                        <ChangeLines row={x} className="mt-0.5" />
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block font-semibold text-ink tabular">{tl(c.total)}</span>
                        <span className="block text-xs text-ink-mute">{soz.isverenMaliyeti2}</span>
                      </span>
                    </button>
                    <dl className={cn("grid grid-cols-2 gap-x-3 gap-y-1 pl-[42px] text-[13px] sm:max-w-md", !x.inRangeNow && "opacity-60")}>
                      <dt className="text-ink-mute">{soz.tahminiBrut}</dt>
                      <dd className="text-right text-ink tabular">{tl(c.gross)}</dd>
                      <dt className="text-ink-mute">{soz.isciKesintileri}</dt>
                      <dd className="text-right text-ink tabular">{tl(c.deductions)}</dd>
                      <dt className="text-ink-mute">{soz.isverenSgkIssizlik}</dt>
                      <dd className="text-right text-ink tabular">
                        {tl(c.employerSgk + c.employerUnemployment)}
                        {/* Tablodaki gibi altında ikisi ayrı: SGK + işsizlik */}
                        <span className="block text-xs text-ink-mute">
                          <span className="sr-only">{soz.sgk} </span>
                          {tl(c.employerSgk)} + <span className="sr-only">{soz.issizlik} </span>
                          {tl(c.employerUnemployment)}
                        </span>
                      </dd>
                    </dl>
                    {/* Uzun durum sözü ile düğmeler dar telefonda yan yana sığmazsa düğmeler alt satıra iner (Sabit giderler gibi) */}
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pl-[42px]">
                      <RangeBadge status={x.status} range={x} currentMonth={currentMonth} />
                      <div className="ml-auto">{rowActions(x)}</div>
                    </div>
                  </li>
                );
              })}
              <li className="flex items-baseline justify-between gap-3 px-5 py-3.5 font-semibold text-ink">
                <span>{soz.toplam2(monthLabel(currentMonth))}</span>
                <span className="tabular">{tl(sums.total)}</span>
              </li>
            </ul>
          </>
        )}

        {/* Geçmiş: ayrılan personel ve maaş değişiklikleri (kapalı gelir) */}
        <div className="border-t border-line px-5 py-3.5">
          <Disclosure
            title={soz.gecmis}
            summary={
              ended.length || changes.length
                ? [ended.length ? soz.ayrilan2(ended.length) : "", changes.length ? soz.maasDegisikligi(changes.length) : ""].filter(Boolean).join(" · ")
                : soz.henuzYokAyrilanPersonel
            }
            headClassName="pointer-coarse:min-h-11"
          >
            <div className="space-y-5 pt-3 pb-1">
              {ended.length ? (
                <div>
                  <p className="mb-2 text-[13px] font-medium text-ink-soft">{soz.ayrilanPersonel}</p>
                  <ul className="divide-y divide-line rounded-card bg-surface ring-1 ring-line">
                    {ended.map((x) => (
                      <li key={x.id} className={cn("flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3.5 py-2.5", x.id === flash && FLASH)}>
                        <button type="button" onClick={() => setEditing(x)} className="min-w-0 cursor-pointer text-left">
                          <span className="block text-sm font-medium text-ink">{x.name}</span>
                          <span className="block text-xs text-ink-mute">
                            {soz.sonMaas(rangeText(x, dil), payLabel(x.kind, x, dil))}
                          </span>
                        </button>
                        <span className="flex items-center gap-1.5">
                          <Button size="xs" variant="secondary" onClick={() => setResuming(x)}>
                            <CirclePlay size={14} /> {soz.devamEttir}
                          </Button>
                          {!x.deleteBlocker ? (
                            <IconButton label={soz.sil(x.name)} tone="danger" onClick={() => setDeleting(x)}>
                              <Trash2 size={15} />
                            </IconButton>
                          ) : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {changes.length ? (
                <div>
                  <p className="mb-2 text-[13px] font-medium text-ink-soft">{soz.maasDegisiklikleri}</p>
                  <ul className="divide-y divide-line rounded-card bg-surface ring-1 ring-line">
                    {changes.map(({ x, h, prev }) => (
                      <li key={h.versionId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-3.5 py-2.5 text-[13px]">
                        <span className="min-w-0">
                          <span className="font-medium text-ink">{x.name}</span>
                          <span className="text-ink-mute">
                            {soz.itibariyla2(" ", monthLabel(h.fromMonth!))} <span className="font-semibold text-ink tabular">{payLabel(x.kind, h, dil)}</span> {soz.once(" ", payLabel(x.kind, prev, dil))}
                          </span>
                        </span>
                        <Button size="xs" variant="ghost" onClick={() => askUndo(x, h.versionId!)}>
                          <Undo2 size={14} /> {soz.geriAl}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {!ended.length && !changes.length ? (
                <p className="text-[13px] text-ink-mute">
                  {soz.birMaasiBuAydan}
                </p>
              ) : null}
            </div>
          </Disclosure>
        </div>

        {/* SGK oranları: nadiren değişir, kapalı gelir. Bütün aylar için geçerlidir. */}
        <div ref={ratesRef} id={RATES_ANCHOR} className="scroll-mt-20 border-t border-line">
          <button
            type="button"
            aria-expanded={ratesOpen}
            aria-controls={ratesId}
            disabled={oranlarKilitli}
            onClick={() => setRatesOpen((o) => !o)}
            className="flex w-full cursor-pointer items-center justify-between gap-3 px-5 py-3.5 text-left"
          >
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-ink">{soz.sgkOranlari}</span>
              <span className="block text-[13px] text-ink-mute tabular">
                {rateSummary}
                {ratesDirty ? <span className="ml-1.5 font-medium text-warn">{soz.kaydedilmedi}</span> : null}
              </span>
              {oranlarKilitli ? <span className="block text-[13px] text-ink-mute">{soz.butunSubelerdeAyniYalniz}</span> : null}
            </span>
            <span hidden={oranlarKilitli} className={buttonClass("secondary", "sm", oranlarKilitli ? "hidden" : "pointer-events-none")}>
              {ratesOpen ? soz.gizle : soz.duzenle2}
              <motion.span
                className="inline-flex"
                initial={false}
                animate={{ rotate: ratesOpen ? 180 : 0 }}
                transition={reduce ? { duration: 0 } : SPRING_PRESS}
                aria-hidden="true"
              >
                <ChevronDown size={16} />
              </motion.span>
            </span>
          </button>
          <motion.div
            id={ratesId}
            initial={false}
            animate={{ gridTemplateRows: ratesOpen ? "1fr" : "0fr", opacity: ratesOpen ? 1 : 0 }}
            transition={reduce ? { duration: 0 } : { duration: 0.34, ease: EASE_OUT }}
            className="grid"
            inert={!ratesOpen}
          >
            <div className="min-h-0 overflow-hidden">
              <form
                noValidate
                className="px-5 pb-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!ratesBusy && ratesDirty && !ratesLegal) void saveRates();
                }}
              >
                {ratesLegal ? (
                  <Notice tone="neutral" size="sm" className="mb-3" title={soz.bordroKuralindanHesapKurali}>
                    {soz.ayindaTamZamanliPersonelin(fromMonthText(eff.month, dil), legalRates
                      ? soz.isciIsveren2(pct(legalRates.isciSgk, 2), pct(legalRates.isciIssizlik, 2), pct(legalRates.isverenSgk, 2), pct(legalRates.isverenIssizlik, 2))
                      : "")}
                  </Notice>
                ) : null}
                <Well className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {RATE_FIELDS(soz).map((fd) => {
                    const v = check.values[fd.key];
                    const err = check.errors[fd.key];
                    const warn = check.warnings[fd.key];
                    return (
                      <Field
                        key={fd.key}
                        label={fd.label}
                        htmlFor={`rate-${fd.key}`}
                        error={err}
                        hint={
                          <>
                            {/* Yazılanın nasıl okunduğu: "= %15,75" (yanlış girilen değer hemen görünsün) */}
                            {v !== null ? <span className="font-medium text-ink-soft tabular">= {pct(v, 2)}</span> : null}
                            {warn ? (
                              <span className="block font-medium text-warn">{warn}</span>
                            ) : ratesLegal && fd.key === "isverenSgk" ? (
                              <span className="block">{soz.buAyKullanilmazBordro}</span>
                            ) : fd.hint ? (
                              <span className="block">{fd.hint}</span>
                            ) : null}
                          </>
                        }
                      >
                        <NumberInput
                          id={`rate-${fd.key}`}
                          value={r[fd.key]}
                          onChange={(e) => setR({ ...r, [fd.key]: e.target.value })}
                          readOnly={ratesLegal}
                          aria-readonly={ratesLegal || undefined}
                          aria-invalid={err ? true : undefined}
                          data-warn={warn ? true : undefined}
                          className="cell-input"
                        />
                      </Field>
                    );
                  })}
                </Well>
                {check.formError ? (
                  <Notice tone="bad" size="line" className="mt-2.5" title={check.formError} />
                ) : null}
                <EffectivePicker className="mt-3" value={eff} onChange={setEff} months={effectiveMonths} idPrefix="sgk-oran" />
                <p className="mt-2.5 text-xs leading-5 text-ink-mute">
                  {soz.yuzdeOlarakYazin14(closedAll.length ? soz.kapaliAylar(spanText(closedAll, dil)) : "")}
                  {/* Sunucunun ve seçicinin kuralı: Dönem kapanışı'ndaki ay seçilemez, "şu aydan itibaren" kipinde son dönem kapanışı ayına kadar hiçbir ay seçilemez; hesabı oturmuş ayı seçmek o ayı (şu aydan itibaren kipinde sonrakileri de) yeni oranla yeniden hesaplar */}
                  {closedAll.some((m) => !effectiveMonths.closed.includes(m))
                    ? soz.bunlardanAyarlarDonemKapanisi
                    : ""}
                </p>
                {/* Sahibin kararı (30 Kasım 2026): teşvik yok, işveren SGK yasal oran; açık en eski aydan itibaren girilir */}
                <p className="mt-1.5 text-xs leading-5 text-ink-mute">
                  {soz.alanlarAyininKayitliOranini(fromMonthText(eff.month, dil), " ")}
                  {nowLegal ? (
                    <>
                      {soz.isverenSgkBuAy(legalRates ? ` (${pct(legalRates.isverenSgk, 2)})` : "")}
                    </>
                  ) : (
                    <>
                      {soz.isverenSgkBuAyGelir(pct(rates.isverenSgk, 2), anyLegal || ratesLegal ? soz.hesapKuraliSurumu3Aylarinda : "")}
                    </>
                  )}{soz.yasalOraniImalatDisi(" ", sgkLegal.year, pct(sgkLegal.rate, 2), pct(sgkLegal.full, 2), sgkOff ? ` ${sgkOffLegalText(sgkOff, sgkLegal.rate, dil)}` : "")}
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                  {ratesDirty ? (
                    <Button variant="ghost" onClick={discardRates} disabled={ratesBusy}>
                      <RotateCcw size={16} /> {soz.vazgec}
                    </Button>
                  ) : null}
                  <Button type="submit" disabled={ratesBusy || !ratesDirty || ratesLegal} className="max-sm:flex-1">
                    <Save size={16} /> {ratesBusy ? soz.kaydediliyor : soz.oranlariKaydet}
                  </Button>
                </div>
              </form>
            </div>
          </motion.div>
        </div>

        <CardFooter>
          <span className="text-[13px] text-ink-mute">
            {soz.personelToplamiSabitGiderler}
          </span>
        </CardFooter>
      </Card>

      {editing ? (
        <StaffDialog
          row={editing === "new" ? null : editing}
          staff={staff}
          branches={branches}
          links={links}
          warnings={warnings}
          settings={st}
          legalNew={legalNew}
          currentMonth={currentMonth}
          closed={closed}
          months={months}
          unchanged={unchanged}
          onClose={() => setEditing(null)}
          onSaved={setFlash}
          onDelete={setDeleting}
          onStop={(x) => {
            setEditing(null);
            setStopping(x);
          }}
          onResume={(x) => {
            setEditing(null);
            setResuming(x);
          }}
          onUnstop={(x) => {
            setEditing(null);
            void unstop(x);
          }}
          onUndo={(x, versionId) => {
            setEditing(null);
            askUndo(x, versionId);
          }}
        />
      ) : null}
      {stopping ? (
        <StopDialog
          open
          onClose={() => setStopping(null)}
          name={stopping.name}
          what="personel"
          range={stopping}
          currentMonth={currentMonth}
          closed={closed}
          months={months}
          deleteBlocker={stopping.deleteBlocker}
          onConfirm={(last) => stop(stopping, last)}
        />
      ) : null}
      {resuming && resuming.endMonth ? (
        <ResumeDialog
          open
          onClose={() => setResuming(null)}
          name={resuming.name}
          what="personel"
          endMonth={resuming.endMonth}
          currentMonth={currentMonth}
          onConfirm={(from, mode) => resume(resuming, from, mode)}
        />
      ) : null}
      <ConfirmDialog
        open={undoing !== null}
        onClose={() => setUndoing(null)}
        onConfirm={() => void confirmUndo()}
        pending={pending}
        tone="primary"
        title={soz.maasDegisikliginiGeriAl}
        confirmLabel={soz.geriAl}
        description={
          undoing ? (
            <>
              <strong className="font-semibold text-ink">{undoing.row.name}</strong>{soz.itibariylaDegisikligiSilinirO(monthLabel(undoing.fromMonth), undoing.label, undoing.back)}
              {(() => {
                const hit = undoing.fromMonth < currentMonth ? closed.filter((m) => m >= undoing.fromMonth) : [];
                return hit.length ? <span className="mt-2 block font-medium text-warn">{soz.kapanmisKarZarariDa(spanText(hit, dil))}</span> : null;
              })()}
            </>
          ) : null
        }
      />
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
        pending={pending}
        title={soz.personeliSil}
        confirmLabel={soz.personeliSil}
        description={
          deleting ? (
            <>
              <strong className="font-semibold text-ink">{deleting.name}</strong> {soz.kaliciOlarakSilinecekVe}
            </>
          ) : null
        }
      />
    </div>
  );
}

function StaffDialog({
  row,
  staff,
  branches,
  links,
  warnings,
  settings,
  legalNew,
  currentMonth,
  closed,
  months,
  unchanged,
  onClose,
  onSaved,
  onDelete,
  onStop,
  onResume,
  onUnstop,
  onUndo,
}: {
  row: StaffRow | null;
  staff: StaffRow[];
  branches: StaffBranches;
  links: StaffLinkOptions;
  warnings: StaffWarning[];
  /** Hesapta kullanılan oranlar (yazılan geçerli oranlar ya da kayıtlı oranlar) */
  settings: Settings;
  /** Sürüm 3 ayında yeni tam zamanlı kişinin bordro bağlamı; değilse null */
  legalNew: LegalSlipInput | null;
  currentMonth: string;
  closed: string[];
  months: string[];
  /** Diğer kişiler olduğu gibi (sıra korunsun) */
  unchanged: (except?: number) => { id: number; name: string; netSalary: number; extras: number; mealCard: boolean; dailyWage: number; effectiveFrom: string }[];
  onClose: () => void;
  onSaved: (id: number) => void;
  onDelete: (row: StaffRow) => void;
  onStop: (row: StaffRow) => void;
  onResume: (row: StaffRow) => void;
  onUnstop: (row: StaffRow) => void;
  onUndo: (row: StaffRow, versionId: number) => void;
}) {
  const dil = useDil();
  const soz = useMetin(personelMetin);
  const { monthLabel, num, tl } = useBicim();
  const formId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const netRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [name, setName] = useState(row?.name ?? "");
  const [net, setNet] = useState(row ? num(row.netSalary, 2) : "");
  const [ext, setExt] = useState(row ? num(row.extras, 2) : "");
  const [branch, setBranch] = useState(row?.branchId ?? branches.fallback);
  // Faz 5: yemek kartı, tür (yalnız yeni kişide seçilir), günlük ücret, Vardiya / hesap bağlantısı (önseçim yok)
  const [meal, setMeal] = useState(row?.mealCard ?? false);
  const [kind, setKind] = useState<StaffKind>(row?.kind ?? "full_time");
  const [daily, setDaily] = useState(row ? num(row.dailyWage, 2) : "");
  useYazimDili(dil, (yazildigi) => {
    for (const yaz of [setNet, setExt, setDaily]) yaz((t) => taslakSayisi(t, yazildigi, dil));
  });
  const [link, setLink] = useState<string>(row ? linkValue(row) : "");
  const [choice, setChoice] = useState<MonthChoice>(() =>
    row?.status === "ended" ? { mode: "month", month: row.valueMonth } : { mode: "current", month: row?.status === "upcoming" ? row.valueMonth : currentMonth },
  );
  const partTime = kind === "part_time";
  const netValue = partTime ? 0 : parseOrZero(net, dil);
  const extValue = parseOrZero(ext, dil);
  const dailyValue = partTime ? parseOrZero(daily, dil) : (row?.dailyWage ?? 0);
  const nameError = tried && !name.trim() ? soz.adiniYazin : null;
  const netError = partTime ? null : amountError(net, soz.tutariSayiOlarakYazin, dil);
  const extError = amountError(ext, soz.tutariSayiOlarakYazinOr, dil);
  const dailyError = partTime ? amountError(daily, soz.tutariSayiOlarakYazinOr1, dil) : null;
  const valid = netValue !== null && extValue !== null && dailyValue !== null;
  const changed =
    !!row &&
    valid &&
    (Math.abs(netValue - row.netSalary) > 1e-9 || Math.abs(extValue - row.extras) > 1e-9 || meal !== row.mealCard || Math.abs(dailyValue - row.dailyWage) > 1e-9);
  const eff = choiceValue(choice, currentMonth);
  const linked = parseLinkValue(link);
  const draft = { id: row?.id ?? 0, name, netSalary: netValue ?? 0, extras: extValue ?? 0, mealCard: meal, kind, dailyWage: dailyValue ?? 0, ...linked };
  // Part-time'ın günü Vardiya'dan: bağlantı değişmediyse satırın bu ayki günü, yoksa bilinmiyor (kayıttan sonra sayılır)
  const calledDays = partTime && row && link === linkValue(row) ? row.calledDays : null;

  // AsilPOS'ta çalıştığı gün (LM-4b): satırın bu ayki günü (kişinin kimliğine bağlı; tür ve maaş değişse de aynı)
  const asilposDays = row?.asilposMealDays ?? null;
  // Sürüm 3 ayında brüt ve maliyet yasal bordrodan (satırın bağlamı; yeni kişide yıl içi matrah 0)
  const legal = row ? row.legal : legalNew;
  const cost = staffCost(staffOf(draft), settings, partTime ? { calledDays, asilposDays } : { asilposDays, legal });
  const before = row ? staffCost(staffOf(row), settings, row.kind === "part_time" ? { calledDays: row.calledDays, asilposDays } : { asilposDays, legal: row.legal }) : null;
  const pay = { netSalary: netValue ?? 0, extras: extValue ?? 0, mealCard: meal, dailyWage: dailyValue ?? 0 };

  const effect: EffectText | null = !row
    ? startText({ choice: eff, currentMonth, closed, what: "personel" }, dil)
    : changed && valid
      ? (() => {
          const from = eff === "all" ? currentMonth : eff;
          const prev = entryAt(row.history, shiftMonth(from, -1)).entry ?? row.history[0];
          return amountChangeText({
            choice: eff,
            currentMonth,
            closed,
            range: row,
            before: prev ? payLabel(kind, prev, dil) : payLabel(kind, row, dil),
            after: payLabel(kind, pay, dil),
            versions: row.history.filter((h) => h.versionId !== null).map((h) => ({ fromMonth: h.fromMonth!, label: payLabel(kind, h, dil) })),
          }, dil);
        })()
      : null;

  // Bağlantı seçicisi: satırın şubesindeki hesaplar (şubesi boş olanlar da) ve Vardiya adları; kayıtlı değer listede yoksa da
  const branchName = (id: string | null) => (id ? (branches.options.find((b) => b.id === id)?.name ?? id) : null);
  // yönetici-kapsamı: sube seçenekler kişinin listesinden (loadStaffLinkOptions)
  const userOptions = links.users.filter((u) => u.branchId === null || u.branchId === branch || `u:${u.id}` === link);
  const nameOptions = links.names.filter((n) => n.branchId === branch || n.ref === link);
  const linkKnown = link === "" || userOptions.some((u) => `u:${u.id}` === link) || nameOptions.some((n) => n.ref === link);
  const linkText = linkLabel(link, links, branchName, dil);
  const rowWarnings = row ? warnings.filter((w) => w.staffIds.includes(row.id)) : [];

  async function save() {
    setTried(true);
    if (!name.trim()) return nameRef.current?.focus();
    if (netValue === null || extValue === null || dailyValue === null || netError || extError || dailyError) return netRef.current?.focus();
    // Şube "Tümü"de boş başlar (şube kapsamı C P2-12): seçilmeden kaydedilmez
    if (!branch) return void (toast.error(cozHata(BRANCH_REQUIRED, dil)), document.getElementById("st-sube")?.focus()); // uyari-kodsuz: form
    setBusy(true);
    const self = {
      id: row?.id ?? null,
      name,
      netSalary: netValue,
      extras: extValue,
      mealCard: meal,
      dailyWage: dailyValue,
      // Tür yalnız yeni kişide seçilir; bağlantı açık seçimle (boş = bağlı değil)
      ...(row ? {} : { kind }),
      ...linked,
      effectiveFrom: !row || changed ? eff : row.valueMonth,
      branchId: branch,
    };
    // Liste sırası korunur: düzenlenen kişi yerinde, yeni kişi sonda
    const list = row ? unchanged().map((x) => (x.id === row.id ? { ...self, id: row.id } : x)) : [...unchanged(), self];
    // Yeni kişide yanıt yolda kaybolursa kişi yazılmış olabilir: ikinci "Kaydet" aynı kişiyi iki kez ekler
    const res = await tryAction(() => saveStaff(list), { maybeSaved: !row });
    setBusy(false);
    // Atılan eylem (E-51): bildirim çıktı, pencere ve yazılanlar yerinde
    if (!res) return;
    if (!res.ok) return toast.error(res.error);
    const id = row?.id ?? res.data.changes.find((c) => !staff.some((s) => s.id === c.id))?.id;
    if (id) onSaved(id);
    toast.success(row ? soz.guncellendi(name.trim()) : soz.eklendi(name.trim()), {
      description: res.data.message ?? soz.aylikIsverenMaliyeti(tl(cost.total)),
    });
    onClose();
  }

  const activeIdx = row ? row.history.indexOf(entryAt(row.history, row.valueMonth).entry ?? row.history[0]) : 0;
  const diff = before ? cost.total - before.total : 0;
  /** Durdur / devam ettir / sil: masaüstünde altbilgide, telefonda formun sonunda */
  const secondary =
    row ? (
      <>
        {row.status === "ended" ? (
          <Button variant="ghost" onClick={() => onResume(row)} disabled={busy}>
            <CirclePlay size={16} /> {soz.devamEttir}
          </Button>
        ) : row.status === "active" && row.endMonth ? (
          <Button variant="ghost" onClick={() => onUnstop(row)} disabled={busy}>
            <CirclePlay size={16} /> {soz.durdurmayiKaldir}
          </Button>
        ) : row.status === "active" ? (
          <Button variant="ghost" onClick={() => onStop(row)} disabled={busy}>
            <CirclePause size={16} /> {soz.durdur}
          </Button>
        ) : null}
        {!row.deleteBlocker ? (
          <Button variant="ghost" className="text-bad hover:bg-bad-soft hover:text-bad" onClick={() => onDelete(row)} disabled={busy}>
            <Trash2 size={16} /> {soz.sil2}
          </Button>
        ) : null}
      </>
    ) : null;

  return (
    <Dialog
      open
      onClose={onClose}
      title={row ? soz.personeliDuzenle : soz.personelEkle}
      description={row ? undefined : soz.netMaasiYazinBrut}
      footerStart={secondary}
      footerStartOnPhone="body"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {soz.vazgec}
          </Button>
          <Button type="submit" form={formId} disabled={busy}>
            {busy ? soz.kaydediliyor : soz.kaydet}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="space-y-3 pb-2"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label={soz.adSoyad} htmlFor="st-n" error={nameError}>
          <Input
            ref={nameRef}
            id="st-n"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={soz.orAyseYilmaz}
            aria-invalid={nameError ? true : undefined}
            maxLength={80}
            autoComplete="off"
            enterKeyHint="next"
            data-autofocus={row ? undefined : true}
          />
        </Field>
        {branches.options.length > 1 ? (
          <Field label={soz.sube} htmlFor="st-sube" tip={soz.maasiBuSubeninGideri}>
            <Select id="st-sube" value={branch} onChange={(e) => setBranch(e.target.value)} aria-invalid={(tried && !branch) || undefined}>
              {branch ? null : <option value="">{soz.subeSecin}</option>}
              {branches.options.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        {row ? (
          <p className="text-xs text-ink-mute">
            {soz.turDegismezDegisiyorsaBu(row.kind === "part_time" ? soz.partTimeGunlukUcret2 : soz.tamZamanli)}
          </p>
        ) : (
          <Field label={soz.calisma} htmlFor="st-kind" tip={soz.partTimeGunlukUcretVardiya}>
            <Select id="st-kind" value={kind} onChange={(e) => setKind(e.target.value as StaffKind)}>
              <option value="full_time">{soz.tamZamanliNetMaas}</option>
              <option value="part_time">{soz.partTimeGunlukUcret2}</option>
            </Select>
          </Field>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {partTime ? (
            <Field
              label={soz.gunlukUcret}
              htmlFor="st-daily"
              error={dailyError}
              tip={soz.isletmeninCagrildigiGunBasina}
            >
              <NumberInput
                ref={netRef}
                id="st-daily"
                value={daily}
                onChange={(e) => setDaily(e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
                enterKeyHint="next"
                placeholder="0"
                aria-invalid={dailyError ? true : undefined}
                className="cell-input pointer-coarse:h-12 pointer-coarse:text-lg"
              />
            </Field>
          ) : (
            <Field label={soz.netMaas2} htmlFor="st-net" error={netError}>
              <NumberInput
                ref={netRef}
                id="st-net"
                value={net}
                onChange={(e) => setNet(e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
                enterKeyHint="next"
                placeholder="0"
                aria-invalid={netError ? true : undefined}
                className="cell-input pointer-coarse:h-12 pointer-coarse:text-lg"
              />
            </Field>
          )}
          <Field
            label={soz.yemekYolPrim2}
            htmlFor="st-ext"
            error={extError}
            tip={soz.yolParasiPrimGibiAylik}
          >
            <NumberInput
              id="st-ext"
              value={ext}
              onChange={(e) => setExt(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              placeholder="0"
              aria-invalid={extError ? true : undefined}
              className="cell-input pointer-coarse:h-12 pointer-coarse:text-lg"
            />
          </Field>
        </div>
        <Field
          label={soz.yemekKarti2}
          htmlFor="st-meal"
          hint={
            partTime
              ? soz.gunlukVardiyaDaCagrildigi(tl(settings.mealCardDaily))
              : asilposDays !== null
                ? soz.gunlukAsilposTaCalistigi(tl(settings.mealCardDaily), monthLabel(row?.valueMonth ?? currentMonth), asilposDays, tl(settings.mealCardDaily * asilposDays))
                : soz.gunlukGunAyarlarPersonel(tl(settings.mealCardDaily), settings.mealCardDays, tl(settings.mealCardDaily * settings.mealCardDays))
          }
        >
          <Checkbox id="st-meal" label={soz.yemekKartiVeriliyor} checked={meal} onChange={(e) => setMeal(e.target.checked)} />
        </Field>
        {meal && extValue !== null && extrasLookLikeMealCard(extValue, settings) ? (
          <Notice tone="neutral" size="sm" title={soz.ekOdemeYemekKarti}>
            {soz.yemekKartiArtikKendi}
          </Notice>
        ) : null}
        <Field
          label={soz.vardiyaHesapBaglantisi}
          htmlFor="st-link"
          tip={soz.buMaasSatiriVardiya}
          hint={
            linkText ? (
              <span>
                {soz.maasSatiri} <strong className="font-medium text-ink-soft">{name.trim() || soz.yeniKisi}</strong>
                {soz.vardiya(branches.options.length > 1 && branchName(branch) ? ` (${branchName(branch)})` : "")} <strong className="font-medium text-ink-soft">{linkText}</strong>
              </span>
            ) : (
              soz.bagliDegilPanelHesabi
            )
          }
        >
          <Select id="st-link" value={link} onChange={(e) => setLink(e.target.value)}>
            <option value="">{soz.bagliDegil}</option>
            {userOptions.length ? (
              <optgroup label={soz.panelHesaplari}>
                {userOptions.map((u) => (
                  <option key={u.id} value={`u:${u.id}`}>
                    {u.name} · {u.email}
                    {u.active ? "" : soz.pasif}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {nameOptions.length ? (
              <optgroup label={soz.vardiyaDaAdiylaHesabiYok}>
                {nameOptions.map((n) => (
                  <option key={n.ref} value={n.ref}>
                    {n.name}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {!linkKnown ? <option value={link}>{linkText ?? link}</option> : null}
          </Select>
        </Field>
        {partTime && link === "" ? (
          <Notice tone="warn" size="sm" title={soz.vardiyaBaglantisiYok}>
            {soz.cagrildigiGunBilinmiyorGunluk}
          </Notice>
        ) : null}
        {rowWarnings.map((w) => (
          <Notice key={w.kind} tone={w.level === "warning" ? "warn" : "neutral"} size="sm" title={w.title}>
            {w.detail}
          </Notice>
        ))}
        {row && !changed ? <p className="-mt-1 text-xs text-ink-mute">{soz.maasiDegistirirsenizHangiAydan(monthLabel(row.valueMonth))}</p> : null}

        {/* Canlı hesap: yazdıkça brüt, kesintiler ve işveren maliyeti (tablodaki bütün tutarlar); part-time'da gün × ücret */}
        {/* Telefonda alt alta satırlar (etiket solda, tutar sağda), genişte iki sütun */}
        {partTime ? (
          <Well className="grid grid-cols-1 gap-1 p-3 text-[13px]">
            <p className="text-ink-mute">
              {calledDays === null
                ? soz.gunVardiyaDanSayilir
                : soz.gunSgkBrutlestirmesiYok(monthLabel(row?.valueMonth ?? currentMonth), calledDays, tl(dailyValue ?? 0), tl(cost.dailyWages), cost.mealCard ? soz.yemekKarti3(tl(cost.mealCard)) : "", extValue ? soz.ek2(tl(extValue)) : "")}
            </p>
            <p className="font-semibold text-ink tabular">{soz.isletmeyeMaliyeti(tl(cost.total))}</p>
          </Well>
        ) : (
          <Well className="grid grid-cols-1 gap-3 p-3 text-[13px] max-sm:gap-0 max-sm:divide-y max-sm:divide-line max-sm:py-1 sm:grid-cols-2">
            <div className="min-w-0 max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-3 max-sm:py-2">
              <p className="text-ink-mute">{soz.tahminiBrut}</p>
              <p className="font-semibold text-ink tabular">{tl(cost.gross)}</p>
            </div>
            <div className="min-w-0 max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-3 max-sm:py-2">
              <p className="text-ink-mute">{soz.isciKesintileri}</p>
              <p className="font-semibold text-ink tabular max-sm:text-right">
                {tl(cost.deductions)}
                {/* Sürüm 3 ayında brüt − net: SGK ve işsizliğin yanında gelir ve damga vergisi de */}
                {legal ? <span className="block text-xs font-normal text-ink-mute">{soz.sgkIssizlikGelirVe}</span> : null}
              </p>
            </div>
            <div className="min-w-0 max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-3 max-sm:py-2">
              <p className="text-ink-mute">{soz.isverenSgkIssizlik}</p>
              <p className="font-semibold text-ink tabular max-sm:text-right">
                {tl(cost.employerSgk + cost.employerUnemployment)}
                <span className="block text-xs font-normal text-ink-mute">
                  {soz.sgkIssizlik(tl(cost.employerSgk), tl(cost.employerUnemployment))}
                </span>
              </p>
            </div>
            <div className="min-w-0 max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-3 max-sm:py-2">
              <p className="text-ink-mute">{soz.isverenMaliyeti}</p>
              <p className="font-semibold text-ink tabular max-sm:text-right">
                {tl(cost.total)}
                {changed && Math.abs(diff) >= 1 ? (
                  <span className={cn("ml-1 block text-xs font-medium sm:inline", diff > 0 ? "text-bad" : "text-good")}>
                    ({diff > 0 ? "+" : "−"}
                    {tl(Math.abs(diff))})
                  </span>
                ) : null}
              </p>
            </div>
          </Well>
        )}

        {!row || changed ? (
          <MonthChoiceField
            legend={row ? soz.yeniMaasHangiAydan : soz.hangiAydanItibarenMaas}
            tip={soz.herAyKendiTutarini}
            value={choice}
            onChange={setChoice}
            currentMonth={currentMonth}
            months={months}
            allLabel={row ? soz.butunAylarGecmisDe : soz.bastanBeriGecmisAylara}
            allHint={row ? soz.yanlisGirilmisBirMaasi : soz.kisiHepCalisiyorduAma}
            effect={effect}
          />
        ) : null}

        {row ? (
          <Disclosure
            title={soz.gecmis}
            summary={`${rangeText(row, dil)} · ${row.history.length > 1 ? soz.maasDegisikligi(row.history.length - 1) : soz.maasDegisikligiYok}`}
            tile
          >
            <div className="space-y-2.5 pt-0.5">
              <HistoryList
                rows={row.history.map((h) => ({ fromMonth: h.fromMonth, versionId: h.versionId, label: payLabel(row.kind, h, dil) }))}
                startMonth={row.startMonth}
                activeIndex={activeIdx}
                onUndo={(h) => h.versionId && onUndo(row, h.versionId)}
                disabled={busy}
              />
              <EffectNote
                effect={{
                  text: `${row.endMonth ? soz.sonAy(monthLabel(row.endMonth)) : ""}${
                    row.deleteBlocker
                      ? soz.silinemezAyrildiysaDurdurunGecmis(row.deleteBlocker)
                      : soz.hicbirKapanmisAyinMaas
                  }`,
                  warn: null,
                }}
              />
            </div>
          </Disclosure>
        ) : null}
      </form>
    </Dialog>
  );
}

