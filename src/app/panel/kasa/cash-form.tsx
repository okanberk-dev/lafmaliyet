"use client";

import { Calculator, Camera, ChevronDown, Copy, MessageCircle, Pencil, Plus, ReceiptText, RotateCw, Send, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";

import { useIsYeri } from "@/components/panel/is-yeri";
import { PhotoPicker, PhotoStatus, usePhotoUpload } from "@/components/panel/photo-picker";
import { SEND_OFFLINE_TEXT, tryAction, useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Input, NumberInput, Select, Textarea } from "@/components/ui/form";
import { BRANCH_LEAVE, useLeaveGuard } from "@/components/ui/leave-guard";
import { Notice } from "@/components/ui/notice";
import { reportAttention, reportFlags } from "@/lib/cash-attention";
import { cashDraftJson, cashDraftKey, droppedPhotosText, kasaKutulariniCevir, kasaYaziminiCevir, leaveDialogText, leaveDropsDraft, parseCashDraft, restorableDraftPhotos, staleCashDraftKeys, type CashDraft } from "@/lib/cash-draft";
import { cashOutCheck, cashOutNoteMissing, cashOutNoteOf, cashOutNoteVisible, cashOutsTotal, cashOutNoteRequired } from "@/lib/cash-outs";
import {
  businessDate,
  CASH_TOLERANCE,
  carryCheck,
  carryDiffText,
  computeCash,
  diffKind,
  diffText,
  mobileMoneyError,
  openingNeedsNote,
  type CashReportFields,
  type CashRevisionRow,
  reportNo,
  revenueWord,
} from "@/lib/cash-report";
import type { ParaBicimi } from "@/lib/format";
import { GIZLENEN_ODEMELER, gizliOdemeler, onlineEtiketi, TUM_ODEME_ALANLARI, tutarliOdemeler, zKatiOzeti, type GizlenenOdeme, type OdemeAlanlari } from "@/lib/kasa-alanlari";
import { asilposDiffs } from "@/lib/asilpos/diffs";
import { staffAutoNote, staffPhotoDiffs } from "@/lib/asilpos/foto";
import { yazarDilinde } from "@/lib/asilpos/otomatik-not";
import { countNeedsReason, countReasonError, type BlindCountLock, blindCountText } from "@/lib/kor-sayim";
import { blindText } from "@/lib/asilpos/kor-kasa";
import { asilposOutsCheck, asilposSummary, formOutsAuto, formOutsTotal, unreceiptedCashOut, type AsilposDay, asilposNoCountText } from "@/lib/asilpos/prefill";
import { OKC_PREFILL_ENABLED, okcHasFigures } from "@/lib/okc-z";
import { okcNeedsHalves, okcHalvesText } from "@/lib/photo-read/okc";
import type { PhotoUploadResponse } from "@/lib/photo-read/reading";
import {
  fieldText,
  photoDiffs,
  cizilenAlanlar,
  posPromptMarks,
  prefillPlan,
  prefillSummary,
  sameValue,
  savedFields,
  type CashPhotoKind,
  type CashReading,
  type PrefillField,
  type PrefillPlan,
  type ReadField,
  type TillField,
  missingText,
} from "@/lib/photo-read/kasa";
import { MAX_OKC_PHOTOS, MAX_REPORT_PHOTOS, readingOffText, type ReadingState, okcPhotosText } from "@/lib/photo-rules";
import { dayMonthTR, daysBetween, longDateTR } from "@/lib/reminders";
import { emailFailedLine } from "@/lib/staff-errors";
import { HANDED_TO_MAX, handedToChoiceOf, handedToInputOf, handedToMissing, type HandedToChoice, type HandedToInput, handoverText } from "@/lib/teslim";
import { cn } from "@/lib/utils";
import { lockCashCount, resendCashReportEmail, submitCashReport } from "@/server/actions/cash-report";
import { requestCashCorrection, requestLateCashReport } from "@/server/actions/cash-requests";
import type { CashEmailOutcome } from "@/server/cash/report-email";
import type { CashOutView } from "@/server/data/cash-outs";
import type { CashPhotoInfo } from "@/server/data/cash-photos";
import type { CashReportDTO } from "@/server/data/cash-reports";
import type { OtherPending, OwnCorrection, OwnDelete } from "@/server/data/cash-requests";

import { copyText } from "../kullanicilar/password-field";
import { CardPhotos, ReadChecks, SavedPhotos, type FormPhoto } from "./cash-photos";
import { DeleteRequestButton, newClientKey, PendingRequests } from "./cash-requests";
import { CashRevisions } from "./cash-revisions";
import { CashBreakdown, DiffHeadline, AsilposDiffList, type OkcAdminView } from "./cash-summary";
import { Fold } from "./fold";
import { OkcCard, type OkcFieldOptions } from "./okc-card";
import { OKC_KEYS, okcFieldsOf, okcValuesOf, type OkcKey, type OkcMoneyKey } from "./okc-form";
import { kurus } from "@/lib/money";
import { kesirAsar } from "@/lib/para";
import { paraMetin } from "@/lib/para-metin";

import { useKasaParasi } from "./kasa-parasi";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { dilYereli, type Dil } from "@/lib/dil";
import { belirsizMi, ortakBicim, sayiYa } from "@/lib/dil/ortak-bicim";
import { belirsizSozu } from "@/lib/dil/sayi-metin";
import { kasaFormMetin } from "./form-metin";

type MoneyKey =
  | "zTotal"
  | "cash"
  | "card"
  | "mealCard"
  | "online"
  | "other"
  | "mobileMoney"
  | "openingCash"
  | "cashIn"
  | "cashOut"
  | "countedCash"
  | "handedOver"
  | "bankPos"
  | "offRevenue"
  | "discounts";
type Key = MoneyKey | OkcKey | "zNo" | "receipts" | "cashOutNote" | "note";
type Values = Record<Key, string>;

/** Boş bırakılamayan tutarlar (ötekiler boşsa 0; banka POS boşsa karşılaştırılmaz) */
const REQUIRED: MoneyKey[] = ["zTotal", "cash", "card", "openingCash", "countedCash"];
const LABELS = (soz: typeof kasaFormMetin.tr): Record<MoneyKey, string> => ({
  zTotal: soz.cashForm.toplamSatis,
  cash: soz.cashForm.nakit,
  card: soz.cashForm.kart,
  mealCard: soz.cashForm.yemekKarti,
  online: "Online",
  other: soz.cashForm.diger,
  mobileMoney: soz.cashForm.mobilPara,
  openingCash: soz.cashForm.acilis,
  cashIn: soz.cashForm.gunIcindeKasayaGiren,
  cashOut: soz.cashForm.gunIcindeCikan,
  countedCash: soz.cashForm.sayilanNakit,
  handedOver: soz.cashForm.teslimEdilen,
  bankPos: soz.cashForm.bankaGunSonu,
  offRevenue: soz.cashForm.odenmezIkram,
  discounts: soz.cashForm.indirim,
});

/** Bildirimde hatalı alanın adı (tutarlar LABELS'tan; yazarkasa alanlarının iletisi adını zaten söyler) */
const FIELD_NAMES = (soz: typeof kasaFormMetin.tr): Partial<Record<Key, string>> => ({ ...LABELS(soz), zNo: "Z no", receipts: soz.cashForm.fisSayisi });

/**
 * Alana gider ve odaklanır. Alan kapalı bir katın içindeyse (Fold, ya da Yazarkasa kartının Ayrıntılar'ı) önce kat
 * açılır: gizli alana kaydırılamaz, odak da düşmez (kişi katı kapatıp yeniden gönderdiyse de)
 */
function goToField(el: HTMLElement | null) {
  if (!el) return;
  const fold = el.closest<HTMLElement>("[hidden]");
  if (fold?.id) {
    const toggle = document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(fold.id)}"]`);
    if (toggle) flushSync(() => toggle.click());
  }
  el.scrollIntoView({ block: "center" });
  el.focus({ preventScroll: true });
}

/**
 * Formda fotoğraftan dolabilen alanlar (Z okuması İndirim'i de doldurur; yazılan değer hiçbir zaman değişmez). Yazarkasa
 * alanları ModPOS'unkilerden ayrı anahtarlardır (çapraz karşılaştırma olmaz)
 */
const READ_FIELDS = ["zTotal", "cash", "card", "mealCard", "online", "other", "offRevenue", "discounts", "zNo", "receipts", "bankPos", ...OKC_KEYS] as const satisfies readonly (ReadField & Key)[];
type FormReadField = (typeof READ_FIELDS)[number];
/**
 * Ön doldurmanın işaretlediği alanlar: fotoğrafınkiler, AsilPOS'un gün sonunun kasa alanları (docs/ASILPOS.md) ve mobil para
 * (yalnız mobil paralı şubede AsilPOS'tan gelir; öbür şubede ön doldurmada anahtarı yoktur, alan işaretsiz kalır)
 */
const MARK_FIELDS = [...READ_FIELDS, ...(["openingCash", "cashIn", "cashOut", "countedCash", "handedOver"] as const satisfies readonly (TillField & Key)[]), "mobileMoney" as const satisfies PrefillField & Key];
type MarkField = (typeof MARK_FIELDS)[number];

/** Taslağın okunuşu (useSyncExternalStore: sunucuda ve hidrasyonda null, sonra bu cihazdaki taslak) */
const noopSubscribe = () => () => {};
function readDraft(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function initialValues(report: CashReportFields | null, carry: { amount: number } | null, outs: CashOutView[], till: AsilposDay["till"] | null | undefined, dil: Dil): Values {
  const { sayiGirdisi: input } = ortakBicim(dil);
  if (report) {
    return {
      zNo: report.zNo ?? "",
      receipts: report.receipts === null ? "" : String(report.receipts),
      zTotal: input(report.zTotal),
      cash: input(report.cash),
      card: input(report.card),
      mealCard: report.mealCard ? input(report.mealCard) : "",
      online: report.online ? input(report.online) : "",
      other: report.other ? input(report.other) : "",
      mobileMoney: report.mobileMoney ? input(report.mobileMoney) : "",
      openingCash: input(report.openingCash),
      cashIn: report.cashIn ? input(report.cashIn) : "",
      cashOut: report.cashOut ? input(report.cashOut) : "",
      cashOutNote: report.cashOutNote ?? "",
      countedCash: input(report.countedCash),
      handedOver: report.handedOver ? input(report.handedOver) : "",
      bankPos: input(report.bankPos),
      offRevenue: input(report.offRevenue),
      discounts: input(report.discounts ?? null),
      note: report.note ?? "",
      ...okcValuesOf(report, dil),
    };
  }
  // Yeni rapor: gün içinde kasadan çıkan satırların toplamı ve adları kendiliğinden gelir; AsilPOS'un önceki gün nakit
  // iadesi (KP-17a) yalnız satır varken toplama eklenir (formOutsAuto), adlara değil; satır yoksa alan boş kalır, AsilPOS'un
  // ön doldurması harcama + teslim + iadeyle doldurur
  const outsAuto = formOutsAuto(outs.length, cashOutsTotal(outs), till);
  return {
    zNo: "",
    receipts: "",
    zTotal: "",
    cash: "",
    card: "",
    mealCard: "",
    online: "",
    other: "",
    mobileMoney: "",
    openingCash: carry ? input(carry.amount) : "",
    cashIn: "",
    cashOut: outsAuto !== null ? input(outsAuto) : "",
    cashOutNote: cashOutNoteOf(outs) ?? "",
    countedCash: "",
    handedOver: "",
    bankPos: "",
    offRevenue: "",
    discounts: "",
    note: "",
    ...okcValuesOf(null, dil),
  };
}

/**
 * Formdan rapor alanları; boş zorunlu ya da okunamayan tutar varsa hatalar. `mobile`: şubede mobil para (M-Pesa) açık
 * (docs/KASA-RAPORU.md › Mobil para): alan okunur, Diğer'i aşamaz (sunucu da aynı kuralla); kapalıysa anahtar hiç gitmez
 */
function readValues(v: Values, date: string, para: ParaBicimi, mobile = false, dil: Dil = "tr"): { fields: CashReportFields | null; errors: Partial<Record<Key, string>> } {
  const soz = kasaFormMetin(dil);
  const { tutarOku } = ortakBicim(dil);
  const errors: Partial<Record<Key, string>> = {};
  const amount = (k: MoneyKey): number | null => {
    const raw = v[k].trim();
    if (!raw) {
      if (REQUIRED.includes(k)) errors[k] = soz.cashForm.gerekliYoksa0Yazin(LABELS(soz)[k]);
      return null;
    }
    const okunan = tutarOku(raw);
    const n = sayiYa(okunan);
    if (n === null || n < 0) {
      errors[k] = belirsizMi(okunan) ? belirsizSozu(raw, dil) : soz.cashForm.gecerliBirTutarYazin;
      return null;
    }
    // Kesirsiz para biriminde (KES) küsurat reddedilir, sessizce yuvarlanmaz; Türk lirası değişmez
    if (kesirAsar(n, para)) {
      errors[k] = paraMetin(dil).kesirsizTutar;
      return null;
    }
    return kurus(n);
  };
  const a = Object.fromEntries((Object.keys(LABELS(soz)) as MoneyKey[]).filter((k) => mobile || k !== "mobileMoney").map((k) => [k, amount(k)])) as Record<MoneyKey, number | null>;
  const receiptsRaw = v.receipts.trim();
  const receipts = receiptsRaw ? Number(receiptsRaw.replace(/\D/g, "")) : null;
  // Yazarkasa bölümü (isteğe bağlı; kuralları sunucuyla aynı metinle, okcFieldsOf)
  const okc = okcFieldsOf(v, para, dil);
  Object.assign(errors, okc.errors);
  if (Object.keys(errors).length || !okc.fields) return { fields: null, errors };
  const fields: CashReportFields = {
    date,
    zNo: v.zNo.trim() || null,
    receipts: receipts !== null && Number.isFinite(receipts) ? receipts : null,
    zTotal: a.zTotal ?? 0,
    cash: a.cash ?? 0,
    card: a.card ?? 0,
    mealCard: a.mealCard ?? 0,
    online: a.online ?? 0,
    other: a.other ?? 0,
    ...(mobile ? { mobileMoney: a.mobileMoney ?? null } : {}),
    openingCash: a.openingCash ?? 0,
    cashIn: a.cashIn ?? 0,
    cashOut: a.cashOut ?? 0,
    cashOutNote: v.cashOutNote.trim() || null,
    countedCash: a.countedCash ?? 0,
    handedOver: a.handedOver ?? 0,
    bankPos: a.bankPos,
    offRevenue: a.offRevenue,
    discounts: a.discounts,
    note: v.note.trim() || null,
    ...okc.fields,
  };
  if (fields.handedOver > fields.countedCash) errors.handedOver = soz.cashForm.teslimEdilenSayilanNakitten;
  const mobileError = mobile ? mobileMoneyError(fields, dil) : null;
  if (mobileError) errors.mobileMoney = mobileError;
  return Object.keys(errors).length ? { fields: null, errors } : { fields, errors };
}

/** Yazarken anlık hesap: zorunlular okunabiliyorsa olması gereken nakit ve fark */
function preview(v: Values, dil: Dil): ReturnType<typeof computeCash> | null {
  const { tutarOku } = ortakBicim(dil);
  const n = (k: MoneyKey) => (v[k].trim() ? sayiYa(tutarOku(v[k])) : null);
  const need = [n("cash"), n("openingCash"), n("countedCash")];
  if (need.some((x) => x === null)) return null;
  return computeCash({
    zTotal: n("zTotal") ?? 0,
    cash: n("cash") ?? 0,
    card: n("card") ?? 0,
    mealCard: n("mealCard") ?? 0,
    online: n("online") ?? 0,
    other: n("other") ?? 0,
    openingCash: n("openingCash") ?? 0,
    cashIn: n("cashIn") ?? 0,
    cashOut: n("cashOut") ?? 0,
    countedCash: n("countedCash") ?? 0,
    handedOver: n("handedOver") ?? 0,
    bankPos: n("bankPos"),
  });
}

function emailLine(status: CashReportDTO["emailStatus"], error: string | null, recipients: number, dil: Dil) {
  const soz = kasaFormMetin(dil);
  if (status === "sent") return { tone: "green" as const, text: soz.cashForm.ePostaGonderildi(recipients ? soz.cashForm.adres(recipients) : "") };
  // Personelin metni sunucudan sabit gelir ("E-posta gitmedi; yöneticiye haber verin…"; E-64), yöneticinin neden
  if (status === "failed") return { tone: "red" as const, text: emailFailedLine(error, dil) };
  if (status === "off") return { tone: "gray" as const, text: soz.cashForm.ePostaKapaliYonetici };
  return null;
}

/** Ön doldurmanın kaynağı: fotoğrafın kimliği ya da AsilPOS'un gün sonu */
type MarkSource = number | "asilpos";

/**
 * Fotoğraftan (ya da AsilPOS'tan) gelen alanın durumu: `from` alana yazanı, `filled` forma yazılan metin (değer hâlâ
 * buysa "Fotoğraftan" / "AsilPOS'tan" rozeti), `warn` turuncu nedeni, `suggest` yazılandan farklı ya da net okunamayan
 * değer ve onu getiren ("Fotoğraftakini yaz", "AsilPOS'takini yaz"). Alana yazınca turuncu kalkar.
 */
interface Mark {
  from: MarkSource;
  filled: string | null;
  warn: string | null;
  suggest: { text: string; photo: number | string; kind: "differs" | "unsure"; from: MarkSource } | null;
}
type Marks = Partial<Record<MarkField, Mark>>;

/** Fotoğraftaki (AsilPOS'taki) değerin ekrandaki hâli */
const shownValue = (field: MarkField, v: number | string, para: ParaBicimi) => (field === "zNo" || field === "receipts" || field === "okcZNo" || field === "okcReceipts" ? String(v) : para.money(Number(v)));

const SOURCE_TEXT = (soz: typeof kasaFormMetin.tr) => ({
  photo: { badge: soz.cashForm.fotograftan, at: soz.cashForm.fotografta, take: soz.cashForm.fotograftakiniYaz },
  asilpos: { badge: soz.cashForm.asilpos, at: soz.cashForm.asilpos2, take: soz.cashForm.asilposYaz },
} as const);
const sourceText = (from: MarkSource, dil: Dil) => {
  const soz = kasaFormMetin(dil);
  return SOURCE_TEXT(soz)[from === "asilpos" ? "asilpos" : "photo"];
};

/**
 * Bir ön doldurmanın (fotoğraf okuması ya da AsilPOS) işaretleri: dolan alan kaynağıyla işaretlenir. Yazılmış ve farklı
 * olanda değer de değeri yazanın işareti de kalır, öneri kendi kaynağıyla eklenir. Net olmayan ve eksik olan turuncu.
 */
function planMarks(m: Marks, plan: PrefillPlan, from: MarkSource, para: ParaBicimi, dil: Dil): Marks {
  const soz = kasaFormMetin(dil);
  const next: Marks = { ...m };
  for (const f of plan.fill) next[f.field as MarkField] = { from, filled: f.text, warn: f.warn, suggest: null };
  for (const d of plan.differs) {
    const prev = m[d.field as MarkField];
    next[d.field as MarkField] = {
      from: prev && prev.filled !== null ? prev.from : from,
      filled: prev?.filled ?? null,
      warn: null,
      suggest: { text: d.text, photo: d.photo, kind: "differs", from },
    };
  }
  for (const u of plan.unsure) {
    // Yazarkasa: tutmayan rakamın tek nedeni ya da (doldurma kapalıyken) öneri, ardından fotoğraftaki değer
    const at = sourceText(from, dil).at;
    const shown = shownValue(u.field as MarkField, u.photo, para);
    next[u.field as MarkField] = {
      from,
      filled: null,
      warn: u.reason ? `${u.reason} ${at} ${shown}.` : soz.cashForm.netOkunamadiFistenYazin(at, shown),
      suggest: { text: u.text, photo: u.photo, kind: "unsure", from },
    };
  }
  for (const f of plan.missing) next[f as MarkField] = { from, filled: null, warn: from === "asilpos" ? asilposNoCountText(dil) : missingText(dil), suggest: null };
  return next;
}

/**
 * AsilPOS gününde formun ilk hâli (docs/ASILPOS.md › Kasa raporu, G7). Yeni rapor (`fill`): AsilPOS'un gün sonu açılışta
 * kendiliğinden uygulanır, fotoğrafınkiyle aynı kuralla (yalnız boş alanlar dolar, yazılmış ve farklı olanın altında
 * "AsilPOS'ta …"). Yazılmış değerlerle açılan form (`compare`: Düzenle, düzeltme önerisi, geç raporun önceki değerleri,
 * Düzeltip onayla): hiçbir alan kendiliğinden değişmez; boş bırakılmış alanın AsilPOS'taki değeri de yalnız öneridir
 * ("AsilPOS'ta …", "AsilPOS'takini yaz"; isteğe bağlı tutarın boşu 0'dır, AsilPOS'ta 0 ise öneri yok). Hiçbir şey kaydedilmez.
 * AsilPOS'un özeti yoksa olduğu gibi.
 */
function withAsilpos(v: Values, asilpos: AsilposDay | null, mode: "fill" | "compare", para: ParaBicimi, markFields: readonly MarkField[], dil: Dil): { values: Values; marks: Marks; filled: number | null } {
  if (!asilpos) return { values: v, marks: {}, filled: null };
  const plan = prefillPlan(asilpos.prefill, Object.fromEntries(markFields.map((f) => [f, v[f]])), undefined, dil);
  if (mode === "compare") {
    const suggested = plan.fill.flatMap((f) => {
      const value = asilpos.prefill.values[f.field]?.value;
      return value === undefined || value === 0 ? [] : [{ field: f.field, photo: value, text: f.text }];
    });
    return { values: v, marks: planMarks({}, { ...plan, fill: [], differs: [...plan.differs, ...suggested], missing: [] }, "asilpos", para, dil), filled: 0 };
  }
  const values = plan.fill.length ? { ...v, ...Object.fromEntries(plan.fill.map((f) => [f.field, f.text])) } : v;
  return { values, marks: planMarks({}, plan, "asilpos", para, dil), filled: plan.fill.length };
}

/**
 * İki banka POS fişi (iki cihaz): ikinci okumada toplama ekle ya da yerine yaz. İkinci fişin rakamı net değilse ya da
 * bir denetime takıldıysa (`warn`) seçilen değer turuncu kalır; net olmayan rakam (`unsure`) soruda da söylenir
 * (posPromptMarks).
 */
interface PosPrompt {
  photoId: number;
  prev: number;
  next: number;
  warn: string | null;
  unsure: string | null;
}

/**
 * Düzenleme öneriye dönünce eklenen fotoğrafın durumu. Ertesi gün (gate "gec") yalnız fotoğraf eklemek doğrudan
 * kaydedilir (değişiklik yok: staffCashGate "direct"); kilitli günde fotoğrafı artık yönetici ekler (staffDayOpen).
 */
function droppedPhotoText(gate: "kilitli" | "gec", dil: Dil): string {
  const soz = kasaFormMetin(dil);
  return gate === "gec"
    ? soz.cashForm.eklediginizFotografOneriyeGitmez
    : soz.cashForm.eklediginizFotografOneriyeGitmez2;
}

/** Geç raporun formdaki durumu: kişinin bekleyen isteğinin sürümü (yoksa 0), nedeni, teslim alanı ve fotoğrafları */
export interface LateFormState {
  version: number;
  reason: string;
  handedTo: HandedToInput | null;
  /** Önceki isteğin fotoğrafları (kişinin kendi küçük resimleri; formdan çıkarılabilir) */
  kept: FormPhoto[];
  /** Bekleyen istek güncelleniyor ("Güncelle ve gönder") */
  updating: boolean;
}

/**
 * Gün sonu kasa raporu: personel ModPOS'un Z raporuna ve kasaya bakıp girer. Yazarken olması gereken nakit ve fark
 * (eksik / fazla) anında görünür; gönderince alıcılara e-posta gider ve "WhatsApp ile gönder" ayrıntılı metni açar.
 * Gönderilmiş rapor özet olarak görünür, "Düzenle" ile yeniden gönderilir (güncellendi diye işaretlenir; önceki sürüm
 * "Değişiklikler"de kalır).
 *
 * Açılış önceki raporun devriyle karşılaştırılır (docs/KASA-RAPORU.md › Açılış ve devir): tutmuyorsa turuncu kutu ve
 * "Devri yaz"; nedeni nota yazılmadan gönderilmez (sunucu da aynı kuralı uygular). Kasayı sayan kişi seçilir.
 *
 * ModPOS Z raporunun ve yazarkasanın (banka POS) Z raporunun fotoğrafı çekilirse rakamlar okunur (docs/FOTOGRAF.md):
 * yalnız boş alanlar dolar ("Fotoğraftan" rozeti), net okunmayan ya da bir denetime takılan alan turuncu olur ve nedeni
 * altında yazar, okunamayan alan boş kalır. Hiçbir şey kendiliğinden kaydedilmez: personel bakıp gönderir; fotoğraflar
 * raporla saklanır. Yazarkasa Z'sinin kartı okc-card.tsx'tedir (docs/planlar/okc-z.md §3.2, D18): değerler ve fotoğraf
 * işaretleri burada, köprüyle (`field` / `textField`); doldurma kapısı kapalıyken (OKC_PREFILL_ENABLED) okunan her rakam
 * öneridir. Yanlış bölüme okutulan fiş öteki bölüme okutulur ("Banka POS Z bölümüne okut" / "ModPOS bölümüne okut");
 * yükleme bölüm başınadır, yazarkasa Z'si okunurken ModPOS Z'si çekilebilir.
 *
 * AsilPOS günü (`asilposMode`: geçiş günü seçili ve gün ondan önce değil; docs/ASILPOS.md › Kasa raporu): Z bölümü "AsilPOS
 * gün sonu (Z)", ModPOS Z fotoğrafı yok (yazarkasa Z bölümü kalır). AsilPOS günün sonunu gönderdiyse (`asilpos`) form
 * açılırken (ve Düzenle'de) Z ve kasa rakamları fotoğrafınkiyle aynı kuralla boş alanlara kendiliğinden yazılır
 * ("AsilPOS'tan" rozeti), yazılmış ve farklı olanın altında "AsilPOS'ta …" ve "AsilPOS'takini yaz"; bant "AsilPOS'tan
 * doldur" ile yeniden uygular. Kaydetmez; personel bakıp gönderir. "Gün içinde çıkan"ın kaynağı panelin Kasadan
 * çıkanlar'ıdır (E-35): AsilPOS'un harcama + teslimi tutmazsa bilgi satırı, fişler varken "AsilPOS'takini yaz" yok.
 * Kayıtlı görünüm AsilPOS'tan farklı yazılanları gösterir (E-09).
 *
 * "Gün içinde kasaya giren" (nakit satış dışında konan: bozuk para, tahsilat, nakit bahşiş) olması gereken nakde eklenir
 * (computeCash). Çoğu gün yoktur: alan tutarı varken, AsilPOS'tan dolunca ya da "Kasaya giren ekle"yle görünür.
 *
 * Personelin sonradan düzeltmesi (docs/KASA-RAPORU.md › Sonradan düzeltme ve silme isteği): kilitli günde "Düzeltme
 * öner", ertesi gün kasa alanı ya da sayan değişince sunucu gönderimi onaya çevirir; form yazılanları koruyarak düzeltme
 * önerisine geçer (fotoğraf yok, "Neden düzeltiyorsunuz?" zorunlu, "Onaya gönder"). Rapor onaya kadar değişmez.
 *
 * Geç rapor (`mode="late"`; docs/KASA-RAPORU.md › Geç rapor): dünden eski bir günü personel Z fotoğrafı (AsilPOS
 * gününde AsilPOS'un gün sonu geldiyse fotoğraf gerekmez, gelmediyse yazarkasa Z'sinin fotoğrafı), Z no ve
 * nedeniyle onaya gönderir; sayan isteyendir (seçici yok), teslim varsa teslim alan seçilir, gün içinde çıkan elle
 * yazılır. Dünün formu gönderilirken gün döndüyse (05:00) sunucu geç rapora çevirir, form yazılanlarla geçer.
 * "Düzeltip onayla" (`mode="review"`): yönetici geç raporu kendi değerleriyle onaylar (fotoğraf, sayan ve neden yok).
 *
 * AsilPOS gününde (G7) yalnız yeni form AsilPOS'un gün sonuyla dolar; yazılmış değerlerle açılan form (Düzenle, öneri,
 * geç raporun önceki değerleri, Düzeltip onayla) yalnız karşılaştırır ve metinleri de öyle der (`asilposCompared`).
 */
export function CashForm({
  date,
  report,
  carry,
  whatsapp,
  recipients,
  canEdit,
  photoUi,
  saved,
  cashOuts,
  next = null,
  counters = [],
  me = null,
  revisions = [],
  locked = false,
  requests = null,
  proposedBy,
  photoRemoval,
  canDeletePhoto = false,
  mode = "report",
  initial = null,
  late = null,
  onReview,
  reviewPending = false,
  onCancel,
  onSent,
  prevOkcZ = null,
  okcAdmin = null,
  asilpos = null,
  asilposMode = asilpos !== null,
  asilposAuto = false,
  asilposPhotoLabel,
  dayPhotoCard = false,
  odemeler = TUM_ODEME_ALANLARI,
  branchId = null,
  blindCount = null,
  handoverAdmins = [],
  birim,
  mobilPara = false,
  turkiyeCihazi = true,
  elleTeslim = false,
}: {
  date: string;
  report: CashReportDTO | null;
  /**
   * Formun kasası (docs/SUBE.md › Yazarken hangi şube): rapor, düzeltme ve silme isteği ve geç rapor bu şubeye gider,
   * gönderim anındaki seçime değil (başka sekmede seçici değişmiş olabilir). Yoksa sunucu seçili kasayı kullanır
   */
  branchId?: string | null;
  /** Önceki raporun ertesi güne devri (açılış kendiliğinden dolar ve onunla karşılaştırılır) */
  carry: { date: string; amount: number } | null;
  whatsapp: { text: string; link: string } | null;
  /** Kaç adrese e-posta gider (adresler personele gösterilmez); e-posta kapalıysa ya da gönderim kurulmamışsa 0 */
  recipients: number;
  canEdit: boolean;
  /** Fotoğraf deposu var mı, okuma durumu, bakan yönetici mi */
  photoUi: { storage: boolean; reading: ReadingState; admin: boolean; me: string };
  /** Kayıtlı raporun fotoğrafları (görebilene; kapanmış günde personele boş) ve okumaları ("Fotoğraftan farklı") */
  saved: CashPhotoInfo | null;
  /** Günün kasadan çıkan satırları */
  cashOuts: CashOutView[];
  /** Sonraki günün raporu (açılışı bu raporun devriyle karşılaştırılır) */
  next?: { date: string; openingCash: number } | null;
  /** "Kasayı sayan" seçenekleri: etkin kullanıcılar (kayıtlı pasif sayan "(pasif)" ekiyle) */
  counters?: { id: number; name: string }[];
  /** Formu açan kişi (yeni raporda sayan o) */
  me?: { id: number; name: string } | null;
  /** Kayıtlı raporun önceki sürümleri */
  revisions?: CashRevisionRow[];
  /** Personel: ertesi günün raporu girildi, bu rapor yönetici onayıyla düzeltilir ("Düzeltme öner") */
  locked?: boolean;
  /** Personel: bu raporun bekleyen istekleri (kendisininki tam, başkalarınınki yalnız adı) */
  requests?: { own: (OwnCorrection | OwnDelete)[]; others: OtherPending[] } | null;
  /** Onaylanan düzeltme önerilerinin önerenleri (sürüme göre; "Değişiklikler") */
  proposedBy?: Record<number, string>;
  /** Personel: kayıtlı raporun fotoğraflarında kaldırma isteği ("ok" açılabilir, "pending" bekliyor, "blocked" olmaz) */
  photoRemoval?: Record<number, "ok" | "pending" | "blocked">;
  /** Kayıtlı raporun "Fotoğrafı sil"i: yalnız yönetici (sayfa `isAdmin` ile verir; sunucu eylemi `requireAdmin`) */
  canDeletePhoto?: boolean;
  /** "report" gün sonu raporu; "late" personelin geç raporu; "review" yöneticinin "Düzeltip onayla"sı */
  mode?: "report" | "late" | "review";
  /** Geç rapor ve "Düzeltip onayla": rapor yokken formun ilk değerleri */
  initial?: CashReportFields | null;
  /** Geç rapor: kişinin bekleyen ya da reddedilen isteği (sürüm, neden, teslim alan, önceki fotoğraflar) */
  late?: LateFormState | null;
  /** "Düzeltip onayla": yöneticinin değerleri karta gider */
  onReview?: (fields: CashReportFields) => void;
  reviewPending?: boolean;
  /** Geç rapor ve "Düzeltip onayla": Vazgeç */
  onCancel?: () => void;
  /** Geç rapor onaya gitti */
  onSent?: () => void;
  /**
   * Önceki yazarkasa Z'si (yalnız gün ve numara): formun Z no denetimi (docs/planlar/okc-z.md §3.6). Kümülatif
   * personele gitmez (D17)
   */
  prevOkcZ?: { date: string; zNo: string } | null;
  /** Yönetici: kayıtlı raporun yazarkasa kümülatifi ve "Kümülatifi temizle" (personelde hep boş) */
  okcAdmin?: OkcAdminView | null;
  /** AsilPOS'un bu günün sonu (Z ve kasa rakamları); yoksa "AsilPOS'tan doldur" görünmez */
  asilpos?: AsilposDay | null;
  /** Günün kasası AsilPOS (geçiş gününden sonra; gönderimi gelmemiş olsa da): Z bölümü AsilPOS'un, ModPOS fotoğrafı yok */
  asilposMode?: boolean;
  /**
   * Rapor AsilPOS'un gün sonundan kendiliğinden yazıldı (gün sonu tam, 24 Kasım 2026): personele rakamlar salt okunur,
   * tek işi gün sonu fotoğrafı (sayfanın "Gün sonu fotoğrafı" kartı). Düzenle, silme isteği ve düzeltme önerisi personelde
   * yok: düzeltme AsilPOS'ta yapılır (föy, yeniden açma), AsilPOS yeniden gönderir. WhatsApp ile gönder ve Metni kopyala
   * var, metin kör kasanın sayımsız metni (28 Kasım 2026). Yönetici Düzenle'yi görür; elle düzelttiği alanı sonraki
   * otomatik güncelleme ezmez
   */
  asilposAuto?: boolean;
  /** AsilPOS gününün gün sonu fotoğrafının adı (asilposPhotoLabel: "Pavo gün sonu fişi"); yoksa türün adı */
  asilposPhotoLabel?: string;
  /**
   * Sayfada AsilPOS gününün "Gün sonu fotoğrafı" kartı var (gün sonu geldi): yazarkasanın fişi oradan eklenir, formda
   * ikinci bir yazarkasa fotoğraf seçicisi çizilmez (aynı fiş iki kartta istenmesin)
   */
  dayPhotoCard?: boolean;
  /**
   * Şubenin ülkesine bağlı ödeme alanları (src/lib/kasa-alanlari.ts): yurt dışı şubesinde "Yemek kartı" ve "Online"
   * çizilmez. Gizli alanda tutar varsa (kayıtlı rapor, AsilPOS'un gün sonu, taslak) alan yine çizilir. Yoksa Türkiye'ninki
   */
  odemeler?: OdemeAlanlari;
  /**
   * Kör sayım (Tuzla; src/lib/kor-sayim.ts, docs/KASA-RAPORU.md › Kör sayım): personelde ve bu günde geçerliyse verilir;
   * `lock` geçerli sayım (yoksa null). Sayım kilitlenmeden olması gereken ve kasa farkı çizilmez, rapor gönderilmez;
   * kilitli sayım salt okunur, "Sayımı değiştir" nedeniyle yeni sayım yazar (yöneticiye görünür). Yöneticide verilmez
   */
  blindCount?: { lock: BlindCountLock | null } | null;
  /** "Kime" seçicisinin yönetici kullanıcıları (Teslim defteri; sayımdan sonra teslim) */
  handoverAdmins?: { id: number; name: string }[];
  /**
   * Tutarların para birimi: Onaylar'ın kartı isteğin şubesininkini verir. Kasa raporu sayfasında verilmez: sayfanın para
   * birimi (`SayfaParasi`)
   */
  birim?: string | null;
  /**
   * Şubede mobil para (M-Pesa) açık (src/lib/branch-features.ts mobilParaAcik; yalnız Kenya): Z'nin katlı bölümünde
   * Diğer'in altında "Mobil para (M-Pesa)" alanı (Diğer'in içindeki pay). Kapalıyken alan yok, anahtar gönderilmez
   */
  mobilPara?: boolean;
  /**
   * Şubede Türkiye'nin cihazları (yazarkasa, banka POS Z'si) beklenir mi (`turkiyeCihaziOf`; docs/KASA-RAPORU.md › Ülkeye
   * bağlı alanlar). false iken yazarkasa kartı ve fiş fotoğrafı kartı çizilmez; kayıtlı rakamı ya da fotoğrafı olan
   * raporda yine çizilir (gizli alan değer düşürmez). Verilmezse Türkiye'nin formu
   */
  turkiyeCihazi?: boolean;
  /**
   * Geç raporun "Teslim alan"ında "Başka biri" (adı yazılır): mağazanın ve yurt dışı şubesinin kasasında liste yalnız o
   * şubenin kişileri. Kafelerde yok: liste bugünkü gibi
   */
  elleTeslim?: boolean;
}) {
  const dil = useDil();
  const soz = useMetin(kasaFormMetin);
  // Örnekler mağazada kafeye özgü sözle yazılmaz (docs/DIL.md › Mağazanın sözü)
  const kafe = useIsYeri() === "kafe";
  const { tutarOku, sayiGirdisi: input } = ortakBicim(dil);
  // Tutarlar formun kasasının para biriminde (docs/PARA-BICIMI.md); KES'te küsuratsız
  const para = useKasaParasi(birim);
  const { money } = para;
  // Ön doldurmanın, "AsilPOS'tan doldur"un ve bandın alanları: formun çizdikleri (mobil para yalnız mobil paralı şubenin
  // Kasa raporu formunda; geç rapor ve "Düzeltip onayla" çizmez, orada gizli alan dolmaz ve farklı sayılmaz)
  const markFields = cizilenAlanlar(MARK_FIELDS, mobilPara);
  // Öğe kimlikleri form başına: Onaylar'da iki "Düzeltip onayla" formu aynı anda açıkken etiket, odak ve kaydırma
  // öteki karta gitmesin
  const uid = useId();
  const fid = (name: string) => `${uid}k-${name}`;
  const [editing, setEditing] = useState(report === null);
  // AsilPOS gününde yeni formun ilk hâli AsilPOS'un gün sonuyla; yazılmış değerlerle açılan form yalnız karşılaştırır
  // (withAsilpos). Kayıtlı rapor görünümde açılır, Düzenle'de karşılaştırılır
  const [opening] = useState(() => {
    const o = withAsilpos(initialValues(report ?? initial, carry, cashOuts, report === null ? (asilpos?.till ?? null) : null, dil), report === null ? asilpos : null, initial === null ? "fill" : "compare", para, markFields, dil);
    // Kör sayım: kilitlenmiş sayım yeni raporun sayılanıdır (sayfa yenilense de)
    return blindCount?.lock && !report && !initial ? { ...o, values: { ...o.values, countedCash: input(blindCount.lock.amount) } } : o;
  });
  const [values, setValues] = useState<Values>(opening.values);
  const initialCounter = report?.countedBy ?? report?.submittedBy ?? me?.id ?? null;
  const [counter, setCounter] = useState<number | null>(initialCounter);
  // Formun açıldığı hâl (taslak ve ayrılma uyarısı yalnız bundan farklı yazılanlara bakar; Düzenle ve öneri yeniden kurar)
  const [baseline, setBaseline] = useState<{ values: Values; counter: number | null }>(() => ({ values: opening.values, counter: initialCounter }));
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [pending, start] = useActionTransition();
  const [resending, setResending] = useState(false);
  const [photos, setPhotos] = useState<FormPhoto[]>(() => late?.kept ?? []);
  const [marks, setMarks] = useState<Marks>(opening.marks);
  const [posPrompt, setPosPrompt] = useState<PosPrompt | null>(null);
  // AsilPOS'un uygulanışı: kaç alan doldu (uygulanmadıysa null); bandın satırı bundan ve alanların şimdiki
  // işaretlerinden (kaçı hâlâ farklı) kurulur, Kasadan çıkanlar'a teslim eklenince "farklı" kendiliğinden düşer
  const [asilposFilled, setAsilposFilled] = useState<number | null>(opening.filled);
  // Form yazılmış değerlerle mi açıldı (karşılaştırma: Düzenle, düzeltme önerisi, geç raporun önceki değerleri, Düzeltip
  // onayla): metinler "doldu" değil "karşılaştırıldı" der
  const [asilposCompared, setAsilposCompared] = useState(asilpos !== null && report === null && initial !== null);
  // "Gün içinde kasaya giren" çoğu gün yok: alan tutarı varken, AsilPOS'tan dolunca ya da "Kasaya giren ekle"yle görünür
  const [cashInOpen, setCashInOpen] = useState(false);
  // Ülkenin formunda olmayan ama tutarı olduğu için çizilen ödeme alanları (src/lib/kasa-alanlari.ts)
  const [acilanOdemeler, setAcilanOdemeler] = useState<GizlenenOdeme[]>([]);
  // "Kasayı sayan" tek satır ("… (siz) · Değiştir"); Değiştir'e basınca seçici
  const [counterOpen, setCounterOpen] = useState(false);
  // Fark varken not boşsa ilk gönderim nota götürür (bir kez); ikinci basış notsuz gönderir (not zorunlu değil)
  const [noteAsked, setNoteAsked] = useState(false);
  // Sonuç kartı ekranın altında mı (telefonda sonuç çubuğu yalnız o zaman; kart görününce ya da geçilince çubuk kalkar)
  const resultRef = useRef<HTMLDivElement>(null);
  const [resultBelow, setResultBelow] = useState(false);
  // Düzeltme önerisi: kilitli günde "Düzeltme öner", bekleyen öneriyi "Öneriyi düzenle" ya da sunucunun onaya çevirdiği
  // gönderim (`fromSubmit`: yazılanlar korunur, şerit nedenini söyler)
  // `dropped`: düzenlemede eklenen ve öneriye gitmeyen fotoğraf sayısı (şerit ve bildirim söyler)
  const [proposal, setProposal] = useState<{ gate: "kilitli" | "gec"; fromSubmit: boolean; dropped: number } | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [clientKey, setClientKey] = useState(newClientKey);
  // Geç rapor: "late" kipi ya da 05:00 dönüşünde sunucunun çevirdiği dünün formu
  const [lateTurn, setLateTurn] = useState(false);
  const isLate = mode === "late" || lateTurn;
  const review = mode === "review";
  const [lateReason, setLateReason] = useState(late?.reason ?? "");
  const [handedTo, setHandedTo] = useState<HandedToChoice>(late?.handedTo ? (late.handedTo.kind === "user" ? `user:${late.handedTo.id}` : late.handedTo.kind) : "");
  const [handedName, setHandedName] = useState(late?.handedTo?.kind === "ad" ? late.handedTo.name : "");
  const [handedError, setHandedError] = useState<string | null>(null);
  // Kör sayım: geçerli kilit (kilitleyince ve değiştirince güncellenir) ve "Sayımı değiştir"in alanları
  const [countLock, setCountLock] = useState<BlindCountLock | null>(blindCount?.lock ?? null);
  const [recount, setRecount] = useState<{ amount: string; reason: string; error: string | null } | null>(null);
  const [countPending, startCount] = useActionTransition();
  // Sayımdan sonra teslimin "Kime"si (Teslim defteri): yönetici, banka ya da elle yazılan ad
  const savedHanded = handedToChoiceOf({ name: report?.handedToName ?? null, userId: report?.handedToUserId ?? null });
  const [handChoice, setHandChoice] = useState<HandedToChoice>(savedHanded.choice);
  const [handName, setHandName] = useState(savedHanded.name);
  const [handError, setHandError] = useState<string | null>(null);
  const ownCorrection = requests?.own.find((r): r is OwnCorrection => r.kind === "kasa-duzeltme") ?? null;
  const ownDelete = requests?.own.find((r): r is OwnDelete => r.kind === "kasa-silme") ?? null;
  // Yükleme bölüm başına: yazarkasa Z'si okunurken ModPOS Z'si çekilebilir (docs/planlar/okc-z.md §3.3)
  const zUp = usePhotoUpload();
  const okcUp = usePhotoUpload();
  const live = preview(values, dil);
  const reading = photoUi.reading === "on";
  // Kör sayım yalnız günün raporunda (geç rapor, düzeltme önerisi ve "Düzeltip onayla" yöneticinin onayından geçer)
  const blindOn = blindCount !== null && mode === "report" && !lateTurn && !proposal;
  // Sayım kilitlenmeden olması gereken ve fark çizilmez (kayıtlı raporun farkı zaten görüldü: yalnız yeni raporda)
  const awaitingLock = blindOn && countLock === null && report === null;
  // Kilitli ya da kayıtlı sayılan salt okunur: değişiklik "Sayımı değiştir"le, nedeniyle
  const countReadOnly = blindOn && !awaitingLock;
  // Farkın gösterildiği hesap (kör sayımda kilitlenene kadar yok)
  const diffLive = awaitingLock ? null : live;
  // Sayımdan sonra teslim varken "Kime" (Teslim defteri); geç rapor kendi "Teslim alan"ını sorar, öneri ve "Düzeltip
  // onayla" Kime taşımaz (kayıtlı değer kalır)
  const kimeShown = !isLate && !review && !proposal && (sayiYa(tutarOku(values.handedOver)) ?? 0) > 0;

  // Okuma yükleme bitince gelir: o arada yazılanlara ve işaretlere göre (en son hâlleri) uygulanır
  const valuesRef = useRef(values);
  const marksRef = useRef(marks);
  const dilRef = useRef(dil);
  useEffect(() => {
    valuesRef.current = values;
    marksRef.current = marks;
    dilRef.current = dil;
  }, [values, marks, dil]);

  useEffect(() => {
    const el = resultRef.current;
    if (!editing || !el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setResultBelow(!e.isIntersecting && e.boundingClientRect.top > 0));
    io.observe(el);
    return () => io.disconnect();
  }, [editing]);

  // Gün içinde kasadan çıkan eklenince (sayfa yenilenir, form kalır) toplam ve adlar değişir: alanlar hâlâ
  // kendiliğinden gelen değerdeyse onlar da güncellenir, elle yazılan kalır
  const outsTotal = cashOutsTotal(cashOuts);
  // Önceki gün nakit iadesi (KP-17a) satır değil ama çekmeceden çıktı: kendiliğinden gelen toplama eklenir
  const iadeOut = asilpos?.till.iade ?? 0;
  const outsAuto = formOutsTotal(outsTotal, asilpos?.till);
  const autoOut = formOutsAuto(cashOuts.length, outsTotal, asilpos?.till);
  const auto = { cashOut: autoOut !== null ? input(autoOut) : "", note: cashOutNoteOf(cashOuts) ?? "" };
  const [autoSeen, setAutoSeen] = useState(auto);
  // Dil form açıkken değişti: kutulardaki tutarlar, formun açıldığı hâl ve fotoğraftan ya da AsilPOS'tan gelenlerin
  // karşılaştırıldığı yazım birlikte çevrilir (değişmemiş alan değişmiş görünmez, taslağa yeni dilin yazımı gider)
  const cevriliyor = useYazimDili(dil, (yazildigi) => {
    const cevir = (k: string, v: string) => kasaYaziminiCevir(k, v, yazildigi, dil);
    setValues(kasaKutulariniCevir(values, yazildigi, dil));
    setBaseline({ ...baseline, values: kasaKutulariniCevir(baseline.values, yazildigi, dil) });
    setAutoSeen({ ...autoSeen, cashOut: cevir("cashOut", autoSeen.cashOut) });
    setMarks(
      Object.fromEntries(
        (Object.entries(marks) as [MarkField, Mark][]).map(([k, x]) => [
          k,
          { ...x, filled: x.filled === null ? null : cevir(k, x.filled), suggest: x.suggest && { ...x.suggest, text: cevir(k, x.suggest.text) } },
        ]),
      ),
    );
    if (recount) setRecount({ ...recount, amount: cevir("countedCash", recount.amount), error: null });
    setErrors({});
  });
  if (!cevriliyor && !report && (autoSeen.cashOut !== auto.cashOut || autoSeen.note !== auto.note)) {
    setAutoSeen(auto);
    const follow = (v: Values): Values => ({
      ...v,
      cashOut: v.cashOut === autoSeen.cashOut ? auto.cashOut : v.cashOut,
      cashOutNote: v.cashOutNote === autoSeen.note ? auto.note : v.cashOutNote,
    });
    setValues(follow);
    // Kendiliğinden gelen değişiklik yazılmış sayılmaz (taslak ve ayrılma uyarısı yalnız kişinin yazdığına bakar)
    setBaseline((b) => ({ ...b, values: follow(b.values) }));
  }

  // ---------------------------------------------------------------- Taslak ve ayrılma uyarısı (bulgu 87)
  // Yazılanlar bu cihazda taslak olarak durur (src/lib/cash-draft.ts): telefon Z fişini çekerken sekmeyi yeniden yüklese,
  // sayfa kapansa da kaybolmaz; form yeniden açılınca "Geri yükle" önerilir. Taslak şube ve gün başına (başka şubenin ya da
  // günün formunda önerilmez) ve raporun sürümüne bağlı (arada başkası gönderdiyse önerilmez); yalnız kişinin değiştirdiği
  // alanlar, kasayı sayan ve formda yüklenen fotoğraflar. Gönderilince, "Sil"le ve başka güne ya da şubeye geçerken silinir.
  // Yazılanlar varken sayfadan çıkmak önce sorar (useLeaveGuard). "Düzeltip onayla" (Onaylar) taslak tutmaz
  const draftOn = mode !== "review" && branchId !== null && canEdit;
  const draftKey = cashDraftKey(branchId ?? "", date);
  const keptPhotos = late?.kept?.length ?? 0;
  const changed = (Object.keys(values) as Key[]).filter((k) => values[k] !== baseline.values[k]);
  const dirty = draftOn && editing && (changed.length > 0 || counter !== baseline.counter || photos.length !== keptPhotos);
  const draftBody = dirty
    ? JSON.stringify({
        values: Object.fromEntries(changed.map((k) => [k, values[k]])),
        counter,
        photos: photos.map((p) => ({ id: p.id, kind: p.kind, createdAt: p.createdAt, byName: p.byName })),
        revision: report?.revision ?? 0,
        branch: branchId ?? "",
        date,
        by: me?.name ?? photoUi.me,
      } satisfies Omit<CashDraft, "at">)
    : "";
  const wroteDraft = useRef(false);
  useEffect(() => {
    try {
      if (draftBody) {
        window.localStorage.setItem(draftKey, cashDraftJson({ ...(JSON.parse(draftBody) as Omit<CashDraft, "at">), at: new Date().toISOString() }, dil));
        wroteDraft.current = true;
      } else if (wroteDraft.current) {
        window.localStorage.removeItem(draftKey);
        wroteDraft.current = false;
      }
    } catch {
      // Gizli pencere ya da dolu depolama: taslaksız devam
    }
  }, [draftBody, draftKey, dil]);
  // Artık açılamayacak günlerin taslakları (14 günden eski) bir kez temizlenir
  useEffect(() => {
    if (!draftOn) return;
    try {
      const keys = Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i) ?? "");
      for (const k of staleCashDraftKeys(keys, businessDate())) window.localStorage.removeItem(k);
    } catch {
      // yok sayılır
    }
  }, [draftOn]);
  // Bant yalnız açılışta var olan taslak için (bu açılışta yazılan, yazılanlar geri alınınca bant olarak çıkmasın)
  const openingDraft = useRef<{ key: string; json: string | null } | null>(null);
  const storedDraft = useSyncExternalStore(
    noopSubscribe,
    () => {
      if (openingDraft.current?.key !== draftKey) openingDraft.current = { key: draftKey, json: readDraft(draftKey) };
      return openingDraft.current.json;
    },
    () => null,
  );
  const [draftGone, setDraftGone] = useState(false);
  const draft = draftOn && !dirty && !draftGone ? parseCashDraft(storedDraft, { branch: branchId ?? "", date, revision: report?.revision ?? 0, keys: Object.keys(opening.values) }, dil) : null;
  const draftPhotos = draft ? restorableDraftPhotos(draft.photos, { admin: photoUi.admin, me: me?.name ?? photoUi.me }) : null;
  function forgetDraft() {
    try {
      window.localStorage.removeItem(draftKey);
    } catch {
      // yok sayılır
    }
    wroteDraft.current = false;
    setDraftGone(true);
  }
  const router = useRouter();
  const [leaveHref, setLeaveHref] = useLeaveGuard(dirty, BRANCH_LEAVE);
  // Pencerenin metni hedefe göre (leaveDialogText): kapanırken son hedefin metni kalsın diye ayrı tutulur
  const [leaveDrops, setLeaveDrops] = useState(false);
  if (leaveHref !== null && leaveDropsDraft(leaveHref, date, businessDate()) !== leaveDrops) setLeaveDrops(!leaveDrops);
  const leaveText = leaveDialogText(leaveDrops, dil);

  const set = (k: Key) => (e: { target: { value: string } }) => {
    setValues((v) => ({ ...v, [k]: e.target.value }));
    if (errors[k]) setErrors((x) => ({ ...x, [k]: undefined }));
    if (k in marks) setMarks((m) => ({ ...m, [k]: { ...m[k as MarkField]!, warn: null, suggest: null } }));
    if (k === "bankPos") setPosPrompt(null);
  };

  function edit() {
    const s = withAsilpos(initialValues(report, carry, cashOuts, undefined, dil), asilpos, "compare", para, markFields, dil);
    setValues(s.values);
    setBaseline({ values: s.values, counter: initialCounter });
    setCounter(initialCounter);
    setErrors({});
    setPhotos([]);
    setMarks(s.marks);
    setPosPrompt(null);
    setAsilposFilled(s.filled);
    setAsilposCompared(asilpos !== null);
    setCashInOpen(false);
    setCounterOpen(false);
    setNoteAsked(false);
    setProposal(null);
    setReason("");
    setReasonError(null);
    setRecount(null);
    setHandChoice(savedHanded.choice);
    setHandName(savedHanded.name);
    setHandError(null);
    setEditing(true);
  }

  /** Düzeltme önerisi: kayıtlı rapordan (kilitli gün) ya da bekleyen önerinin değerlerinden ("Öneriyi düzenle") */
  function propose(from: OwnCorrection | null) {
    if (!report) return;
    edit();
    if (from) {
      const s = withAsilpos(initialValues({ ...report, ...from.proposed }, carry, cashOuts, undefined, dil), asilpos, "compare", para, markFields, dil);
      setValues(s.values);
      setBaseline({ values: s.values, counter: from.proposed.countedBy });
      setMarks(s.marks);
      setAsilposFilled(s.filled);
      setCounter(from.proposed.countedBy);
      setReason(from.message ?? "");
    }
    setProposal({ gate: from?.gate ?? "kilitli", fromSubmit: false, dropped: 0 });
    setClientKey(newClientKey());
  }

  // Öneriye geçilince neden alanına gidilir (telefonda düğme formun altında; alan ekranın dışında kalmasın)
  useEffect(() => {
    if (!proposal?.fromSubmit) return;
    const el = document.getElementById(`${uid}k-reason`);
    el?.scrollIntoView({ block: "center" });
    el?.focus({ preventScroll: true });
  }, [proposal, uid]);

  /** Okumayı forma uygular: yalnız boş alanlar dolar; yeşil özet satırını döner */
  function applyReading(photoId: number, r: CashReading): string | null {
    if (!r.ok) return null;
    const current = valuesRef.current;
    // Yükleme sürerken dil değiştiyse okunan tutarlar formun şimdiki diliyle yazılır
    const dil = dilRef.current;
    const { tutarOku } = ortakBicim(dil);
    // İkinci POS fişi: Banka POS önceki bir POS fotoğrafından geldiyse toplamı mı, yerine mi sorulur
    // (yazarkasa Z'sinin şeridindeki banka gün sonu da; öteki alanları yine uygulanır)
    const prevMark = marksRef.current.bankPos;
    const posValue = r.values.bankPos ? Number(r.values.bankPos.value) : null;
    const askPos = (r.kind === "kasa-pos" || r.kind === "kasa-okc") && posValue !== null && prevMark && prevMark.from !== photoId && prevMark.filled !== null && current.bankPos === prevMark.filled;
    if (askPos) setPosPrompt({ photoId, prev: sayiYa(tutarOku(current.bankPos)) ?? 0, next: posValue, ...posPromptMarks(r, para, dil) });
    if (askPos && r.kind === "kasa-pos") return soz.cashForm.bankaPosFisiOkundu;
    const plan = prefillPlan(r, Object.fromEntries(READ_FIELDS.filter((f) => !(askPos && f === "bankPos")).map((f) => [f, current[f]])), undefined, dil);
    if (plan.fill.length) setValues((v) => ({ ...v, ...Object.fromEntries(plan.fill.map((f) => [f.field, f.text])) }));
    setMarks((m) => planMarks(m, plan, photoId, para, dil));
    const summary = prefillSummary(r.kind, plan, dil);
    return askPos ? soz.cashForm.bankaGunSonuIcin(summary) : summary;
  }

  /** AsilPOS'un gün sonunu forma uygular: fotoğrafınkiyle aynı kural (yalnız boş alanlar dolar); bandın satırını yazar */
  function fillFromAsilpos() {
    if (!asilpos) return;
    const plan = prefillPlan(asilpos.prefill, Object.fromEntries(markFields.map((f) => [f, values[f]])), undefined, dil);
    if (plan.fill.length) {
      setValues((v) => ({ ...v, ...Object.fromEntries(plan.fill.map((f) => [f.field, f.text])) }));
      setErrors((x) => ({ ...x, ...Object.fromEntries(plan.fill.map((f) => [f.field, undefined])) }));
    }
    setMarks((m) => planMarks(m, plan, "asilpos", para, dil));
    setAsilposFilled(plan.fill.length);
  }

  /** Yükleme ya da yeniden okumanın sonucu: fotoğraf listeye (ya da yerine), okuma forma */
  function took(res: PhotoUploadResponse, kind: CashPhotoKind) {
    const r = res.reading && res.reading.kind !== "fis" ? res.reading : null;
    const summary = r ? applyReading(res.photo.id, r) : null;
    const photo: FormPhoto = {
      id: res.photo.id,
      kind,
      createdAt: new Date().toISOString(),
      byName: photoUi.me,
      reading: r,
      error: res.readError ?? (r && !r.ok ? r.error : null),
      advice: !res.readError && r !== null && !r.ok && r.advice === true,
      switchTo: r && !r.ok ? r.switchTo : null,
      canRetry: res.canRetry,
      summary,
    };
    setPhotos((ps) => {
      const i = ps.findIndex((p) => p.id === photo.id);
      if (i < 0) return [...ps, photo];
      const next = [...ps];
      next[i] = { ...photo, createdAt: ps[i].createdAt };
      return next;
    });
  }

  const savedCount = saved?.photos.length ?? 0;
  const photosOf = (k: CashPhotoKind) => photos.filter((p) => p.kind === k);
  // Yazarkasa bölümünde eski banka POS fotoğrafları da görünür (geçiş, docs/planlar/okc-z.md D2: yeniden okunursa kasa-okc olur)
  const savedOf = (k: CashPhotoKind) => saved?.photos.filter((p) => p.kind === k || (k === "kasa-okc" && p.kind === "kasa-pos")) ?? [];
  async function pick(kind: CashPhotoKind, file: File) {
    if (savedCount + photos.length >= MAX_REPORT_PHOTOS) return void toast.error(soz.cashForm.birRaporaEnCok(MAX_REPORT_PHOTOS)); // uyari-kodsuz: form
    if (kind === "kasa-okc" && savedOf("kasa-okc").length + photosOf("kasa-okc").length >= MAX_OKC_PHOTOS) return void toast.error(okcPhotosText(dil)); // uyari-kodsuz: form
    const up = kind === "kasa-z" ? zUp : okcUp;
    // Uzun fiş birleştirilemezse parçalar ayrı fotoğraf: bölümün ve raporun kalan yeri kadar
    const left = MAX_REPORT_PHOTOS - savedCount - photos.length;
    const room = kind === "kasa-okc" ? Math.min(left, MAX_OKC_PHOTOS - savedOf("kasa-okc").length - photosOf("kasa-okc").length) : left;
    const res = await up.upload(file, { kind, day: date, read: reading, room, onMore: (more) => took(more, kind) });
    if (res) took(res, kind);
  }

  async function reread(p: FormPhoto, kind: CashPhotoKind) {
    // Öteki bölümden Banka POS Z bölümüne geçen fotoğraf da bölümün sınırına sayılır (gönderimde reddedilmesin)
    if (kind === "kasa-okc" && p.kind !== "kasa-okc" && savedOf("kasa-okc").length + photosOf("kasa-okc").length >= MAX_OKC_PHOTOS) return void toast.error(okcPhotosText(dil)); // uyari-kodsuz: form
    // Yazarkasa ve eski banka POS (geçiş, D2) aynı bölümün yükleyicisinde
    const up = kind === "kasa-z" ? zUp : okcUp;
    const res = await up.reread(p.id, kind, date);
    if (res) took(res, kind);
  }

  /** Fotoğrafı formdan çıkarır; onun doldurduğu (sonra değiştirilmemiş) alanlar boşalır, getirdiği öneriler kalkar */
  function removePhoto(id: number) {
    setPhotos((ps) => ps.filter((p) => p.id !== id));
    const cleared: Partial<Values> = {};
    const next: Marks = {};
    for (const [k, m] of Object.entries(marks) as [MarkField, Mark][]) {
      if (m.from !== id) {
        next[k] = m.suggest?.from === id ? { ...m, suggest: null } : m;
        continue;
      }
      if (m.filled !== null && values[k] === m.filled) cleared[k] = "";
      // Başka bir fotoğrafın (ya da AsilPOS'un) önerisi alanda kalır
      if (m.suggest && m.suggest.from !== id) next[k] = { from: m.suggest.from, filled: null, warn: null, suggest: m.suggest };
    }
    setMarks(next);
    if (Object.keys(cleared).length) setValues((v) => ({ ...v, ...cleared }));
    if (posPrompt?.photoId === id) setPosPrompt(null);
  }

  function takeSuggestion(k: MarkField) {
    const s = marks[k]?.suggest;
    if (!s) return;
    setValues((v) => ({ ...v, [k]: s.text }));
    setMarks((m) => ({ ...m, [k]: { ...m[k]!, from: s.from, filled: s.text, warn: null, suggest: null } }));
  }

  function posChoice(sum: boolean) {
    if (!posPrompt) return;
    const text = fieldText("bankPos", sum ? posPrompt.prev + posPrompt.next : posPrompt.next, dil);
    setValues((v) => ({ ...v, bankPos: text }));
    setMarks((m) => ({ ...m, bankPos: { from: posPrompt.photoId, filled: text, warn: posPrompt.warn, suggest: null } }));
    setPosPrompt(null);
  }

  /** Okunamayan tutarın nedeni: iki türlü okunan yazım ("1,5" İngilizcede) ayrıca söylenir */
  const tutarHatasi = (yazi: string) => (belirsizMi(tutarOku(yazi)) ? belirsizSozu(yazi, dil) : soz.cashForm.gecerliBirTutarYazin);

  /** Kör sayım: çekmecede sayılanı kilitler (ilk sayım nedensiz). Olması gereken ve fark bundan sonra görünür */
  function lockCount() {
    const raw = values.countedCash.trim();
    const amount = raw ? sayiYa(tutarOku(raw)) : null;
    if (amount === null || amount < 0 || kesirAsar(amount, para)) {
      setErrors((x) => ({ ...x, countedCash: amount !== null && amount >= 0 ? paraMetin(dil).kesirsizTutar : raw ? tutarHatasi(raw) : soz.cashForm.cekmecedeSayilanNakdiYazin }));
      return goToField(document.getElementById(fid("countedCash")));
    }
    startCount(async () => {
      const res = await lockCashCount({ date, amount: kurus(amount), branchId });
      if (!res.ok) return void toast.error(res.error, { duration: 10_000 });
      setCountLock(res.data);
      setValues((v) => ({ ...v, countedCash: input(res.data.amount) }));
      setErrors((x) => ({ ...x, countedCash: undefined }));
      toast.success(soz.cashForm.sayimKilitlendi(money(res.data.amount)), { description: soz.cashForm.olmasiGerekenVeKasa });
    });
  }

  /** "Sayımı değiştir": yeni sayım nedeniyle yazılır (yöneticiye görünür); form yeni sayımla sürer */
  function saveRecount() {
    if (!recount) return;
    const amount = recount.amount.trim() ? sayiYa(tutarOku(recount.amount)) : null;
    if (amount === null || amount < 0) return setRecount({ ...recount, error: tutarHatasi(recount.amount) });
    if (kesirAsar(amount, para)) return setRecount({ ...recount, error: paraMetin(dil).kesirsizTutar });
    const err = countNeedsReason({ counts: countLock ? 1 : 0, hasReport: report !== null }) ? countReasonError(recount.reason, dil) : null;
    if (err) return setRecount({ ...recount, error: err });
    const why = recount.reason.trim() || null;
    startCount(async () => {
      const res = await lockCashCount({ date, amount: kurus(amount), reason: why, branchId });
      if (!res.ok) return void setRecount((r) => (r ? { ...r, error: res.error } : r));
      setCountLock(res.data);
      setValues((v) => ({ ...v, countedCash: input(res.data.amount) }));
      setRecount(null);
      toast.success(soz.cashForm.sayimDegisti(money(res.data.amount)), { description: soz.cashForm.raporuGonderinDegisiklikYoneticiye });
    });
  }

  /** Taslağı forma geri yükler (kayıtlı raporda önce Düzenle açılır): yazılanlar, kasayı sayan, yüklenen fotoğraflar */
  function restoreDraft() {
    if (!draft) return;
    if (!editing) edit();
    // Kör sayım: kilitli sayılan taslaktan ezilmez (değişiklik yalnız "Sayımı değiştir"le)
    setValues((v) => ({ ...v, ...draft.values, ...(countReadOnly ? { countedCash: v.countedCash } : {}) }));
    if (draft.counter !== null) setCounter(draft.counter);
    if (draft.values.cashIn?.trim()) setCashInOpen(true);
    // Personel yalnız kendi yüklediği fotoğrafı geri alır (sunucu başkasınınkini bağlamaz); yönetici hepsini
    const { kept, dropped } = draftPhotos ?? { kept: [], dropped: 0 };
    if (kept.length) {
      const back: FormPhoto[] = kept.map((p) => ({ ...p, reading: null, error: null, switchTo: null, canRetry: false, summary: null }));
      setPhotos((ps) => [...ps.filter((p) => !back.some((b) => b.id === p.id)), ...back]);
    }
    toast.success(soz.cashForm.taslakGeriYuklendi, { description: dropped ? soz.cashForm.rakamlariKontrolEdipGonderin(droppedPhotosText(dropped, dil)) : soz.cashForm.rakamlariKontrolEdipGonderin2 });
  }

  /**
   * Personelin fişsiz çıkışının açıklaması eksik mi (cashOutNoteMissing): yeni raporda ya da çıkış veya açıklaması
   * değiştiyse (eski raporun dokunulmayan satırı yeniden sorulmaz). Yönetici, geç rapor ve "Düzeltip onayla" değil
   */
  function staffOutNoteMissing(fields: CashReportFields): boolean {
    if (photoUi.admin || review || isLate) return false;
    if (report && report.cashOut === fields.cashOut && (report.cashOutNote ?? null) === (fields.cashOutNote ?? null)) return false;
    const { unreceipted } = unreceiptedCashOut(fields.cashOut, cashOuts, asilpos?.till ?? null);
    return cashOutNoteMissing({ unreceipted, note: fields.cashOutNote, outsNote: cashOutNoteOf(cashOuts) });
  }

  function submit() {
    const { fields, errors: errs } = readValues(values, date, para, mobilPara, dil);
    setErrors(errs);
    if (!fields) {
      // Hatalar hemen çizilir: katlı bölümdeki hatalı alanın katı açılır, alan görünür olur (sonra gidilir)
      flushSync(() => setErrors(errs));
      const first = Object.keys(errs)[0] as Key | undefined;
      const name = first ? FIELD_NAMES(soz)[first] : undefined;
      const message = first ? errs[first] : undefined;
      toast.error(soz.cashForm.eksikYaDaHatali, { description: name && message && !message.startsWith(name) ? `${name}: ${message}` : message }); // uyari-kodsuz: form
      // Telefonda düğme formun altında (ya da çubukta): hatalı ilk alana gidilir (yoksa uyarı ekranın dışında kalır)
      goToField(first ? document.getElementById(fid(first)) : null);
      return;
    }
    // Fişsiz çıkış (bulgu 2): personelin "Gün içinde çıkan"ı kasadan çıkan satırlarından fazlaysa neye çıktığı yazılır
    // (sunucu da aynı kuralla). Geç raporda formda günün satırları yok: kararı sunucu verir
    if (staffOutNoteMissing(fields)) {
      flushSync(() => setErrors((x) => ({ ...x, cashOutNote: cashOutNoteRequired(dil) })));
      toast.error(cashOutNoteRequired(dil)); // uyari-kodsuz: form
      goToField(document.getElementById(fid("cashOutNote")));
      return;
    }
    // Kör sayım: sayım kilitlenmeden rapor gönderilmez (sunucu da reddeder)
    if (awaitingLock) {
      flushSync(() => setErrors((x) => ({ ...x, countedCash: blindCountText(dil).lockFirst })));
      toast.error(blindCountText(dil).lockFirst); // uyari-kodsuz: form
      return goToField(document.getElementById(fid("countedCash")));
    }
    // Sayımdan sonra teslimin "Kime"si (Teslim defteri; sunucu da aynı kuralla): yeni raporda ya da tutar değiştiyse
    const kime = kimeShown ? handedToInputOf(handChoice, handName) : null;
    if (kimeShown && handedToMissing({ handedOver: fields.handedOver, to: kime ? soz.cashForm.secildi : null, prev: report ? { handedOver: report.handedOver, handedTo: report.handedToName } : null })) {
      const msg = handChoice === "ad" ? handoverText(dil).nameMissing : handoverText(dil).required;
      flushSync(() => setHandError(msg));
      toast.error(msg); // uyari-kodsuz: form
      return goToField(document.getElementById(fid(handChoice === "ad" ? "handName" : "handChoice")));
    }
    if (review) {
      if (openingNeedsNote({ check: carryCheck(date, fields.openingCash, carry), openingCash: fields.openingCash, prevOpening: null, note: fields.note })) {
        toast.error(soz.cashForm.acilisOncekiGununDevrinden); // uyari-kodsuz: form
        document.getElementById(fid("note"))?.focus();
        return;
      }
      onReview?.(fields);
      return;
    }
    if (isLate) {
      // Geç rapor: Z no, Z fotoğrafı, neden ve (teslim varsa) teslim alan zorunlu; açılış zincirin önceki halkasıyla
      const focus = (id: string) => goToField(document.getElementById(id));
      if (!fields.zNo) {
        // AsilPOS gününde Z no AsilPOS'unkidir (yazarkasa Z'sinin numarası değil; Z AsilPOS'ta 1'den başlar)
        setErrors((x) => ({ ...x, zNo: asilposMode ? soz.cashForm.asilposZNoGerekli : soz.cashForm.zNoGerekliZ }));
        toast.error(asilposMode ? soz.cashForm.asilposZNoGerekli2 : soz.cashForm.zNoGerekli); // uyari-kodsuz: form
        return focus(fid("zNo"));
      }
      // Kanıt: ModPOS gününde Z raporunun fotoğrafı; AsilPOS gününde AsilPOS'un gün sonu, gelmediyse yazarkasa Z'sinin
      // fotoğrafı (sunucu da aynı kuralla: src/server/cash/late.ts)
      if (turkiyeCihazi) {
        if (!asilposMode && !photos.some((p) => p.kind === "kasa-z")) {
          toast.error(soz.cashForm.zRaporununFotografiniEkleyin, { description: soz.cashForm.gecRaporZRaporunun }); // uyari-kodsuz: form
          return document.getElementById(fid("z-photos"))?.scrollIntoView({ block: "center" });
        }
        if (asilposMode && !asilpos && !photos.some((p) => p.kind === "kasa-okc")) {
          toast.error(soz.cashForm.yazarkasaBankaPosZ, { description: soz.cashForm.asilposBuGununSonu }); // uyari-kodsuz: form
          return document.getElementById(fid("okc-photos"))?.scrollIntoView({ block: "center" });
        }
      }
      const why = lateReason.trim();
      if (why.length < 3) {
        setReasonError(soz.cashForm.gecGirmeNedeniniYazin);
        return focus(fid("reason"));
      }
      const to = handedToInputOf(handedTo, handedName);
      if (fields.handedOver > 0 && !to) {
        if (handedTo === "ad") {
          setHandedError(handoverText(dil).nameMissing);
          return focus(fid("handedName"));
        }
        setHandedError(soz.cashForm.teslimEdileniKiminAldigini);
        return focus(fid("handedTo"));
      }
      if (openingNeedsNote({ check: carryCheck(date, fields.openingCash, carry), openingCash: fields.openingCash, prevOpening: null, note: fields.note })) {
        toast.error(soz.cashForm.acilisOncekiGununDevrinden); // uyari-kodsuz: form
        return focus(fid("note"));
      }
      start(async () => {
        const res = await requestLateCashReport({
          ...fields,
          zNo: fields.zNo ?? "",
          reason: why,
          requestVersion: late?.version ?? 0,
          photoIds: photos.map((p) => p.id),
          handedTo: fields.handedOver > 0 ? to : null,
          branchId,
          clientKey,
        });
        if (!res.ok) return void toast.error(res.error, { duration: 10_000 });
        toast.success(soz.cashForm.onayaGonderildi(diffText(res.data.cashDiff, para, dil)), { description: soz.cashForm.yoneticiOnaylayincaKaydaGecer });
        setClientKey(newClientKey());
        forgetDraft();
        onSent?.();
      });
      return;
    }
    if (proposal && report) {
      // Düzeltme önerisi: neden zorunlu; açılış devirle tutmuyorsa ve not boşsa neden nota da yazılır (sunucuda)
      const why = reason.trim();
      if (why.length < 5) {
        setReasonError(soz.cashForm.nedeniEnAz5);
        const el = document.getElementById(fid("reason"));
        el?.scrollIntoView({ block: "center" });
        el?.focus({ preventScroll: true });
        return;
      }
      const { date: _day, ...rest } = fields;
      void _day;
      start(async () => {
        const res = await requestCashCorrection({ date, baseRevision: report.revision, branchId, fields: rest, countedBy: counter, message: why, clientKey });
        if (!res.ok) return void toast.error(res.error, { duration: 10_000 });
        toast.success(soz.cashForm.duzeltmeOnayaGonderildi, { description: soz.cashForm.yoneticiOnaylayincaRaporaIslenir });
        setProposal(null);
        setClientKey(newClientKey());
        forgetDraft();
        setEditing(false);
      });
      return;
    }
    // Açılış önceki devirle tutmuyorsa nedeni nota (sunucu da reddeder; burada not alanına gidilir)
    if (openingNeedsNote({ check: carryCheck(date, fields.openingCash, carry), openingCash: fields.openingCash, prevOpening: report?.openingCash ?? null, note: fields.note })) {
      toast.error(soz.cashForm.acilisOncekiGununDevrinden); // uyari-kodsuz: form
      document.getElementById(fid("note"))?.focus();
      return;
    }
    // Fark var, not boş: bir kez nota götürülür (telefonda sonuç çubuğundan gönderilince not ekranın dışında kalıyordu).
    // Not zorunlu değil: ikinci basış notsuz gönderir
    const diff = computeCash(fields).cashDiff;
    if (diffKind(diff) !== "even" && !fields.note && !noteAsked) {
      setNoteAsked(true);
      toast.info(soz.cashForm.nedeniniNotaYazin(diffText(diff, para, dil)), { description: soz.cashForm.orBozukParaIade });
      const el = document.getElementById(fid("note"));
      el?.scrollIntoView({ block: "center" });
      el?.focus({ preventScroll: true });
      return;
    }
    start(async () => {
      const res = await submitCashReport({
        ...fields,
        countedBy: counter,
        revision: report?.revision ?? 0,
        photos: photos.map((p) => p.id),
        branchId,
        // Teslim yoksa Kime temizlenir. Seçilmediyse null: sunucu da aynı kuralla reddeder (handedToMissing; alan gelmeden
        // önce girilmiş, tutarı değişmeyen raporun boş Kime'si geçer)
        handedTo: fields.handedOver > 0 ? kime : null,
      });
      if (!res.ok) return void toast.error(res.error, { duration: 10_000 });
      // Gün döndü (05:00): dünün raporu artık geç rapor; yazılanlar ve fotoğraflar yerinde, geç rapora geçilir
      if (res.data.needsApproval && res.data.request === "kasa-gec") {
        setLateTurn(true);
        setClientKey(newClientKey());
        toast.info(soz.cashForm.gunDonduBuRapor, { description: soz.cashForm.yazdiklarinizYerindeZFotografini });
        return;
      }
      // Ertesi gün kasa alanı ya da sayan, kilitli gün: hiçbir şey kaydedilmedi; yazılanlar yerinde, öneriye geçilir.
      // Öneri fotoğraf taşımaz: düzenlemede eklenen fotoğraf varsa söylenir
      if (res.data.needsApproval) {
        setProposal({ gate: res.data.gate, fromSubmit: true, dropped: photos.length });
        setClientKey(newClientKey());
        const dropped = photos.length ? ` ${droppedPhotoText(res.data.gate, dil)}` : "";
        toast.info(soz.cashForm.buDegisiklikYoneticininOnayiyla, { description: soz.cashForm.yazdiklarinizYerindeNedeniniYazip(dropped), duration: photos.length ? 12_000 : undefined });
        return;
      }
      const e: CashEmailOutcome = res.data.email;
      // Kayıtlı raporun düzeltmesi "gönderildi" değil (e-posta yalnız ilk gönderimde gider)
      const head = `${report ? soz.cashForm.raporGuncellendi : soz.cashForm.raporGonderildi} · ${diffText(res.data.cashDiff, para, dil)}`;
      if (e.status === "failed") toast.warning(head, { description: e.error ?? soz.cashForm.ePostaGitmedi, duration: 12_000 });
      else toast.success(head, { description: e.status === "sent" ? soz.cashForm.ePostaAdreseGitti(e.to) : soz.cashForm.whatsappIleGonderebilirsiniz });
      // Düzeltme ertesi günün zincirini bozduysa söylenir (ertesi günün açılışı bu raporun devrine dayanır)
      if (res.data.next) {
        toast.warning(soz.cashForm.acilisiBuDevirleTutmuyor(dayMonthTR(res.data.next.date, dil), res.data.nextBroken ? soz.cashForm.artik : ""), {
          description: soz.cashForm.ertesiGununAcilisiniYa,
          duration: 12_000,
        });
      }
      forgetDraft();
      setEditing(false);
    });
  }

  async function resend() {
    if (!report) return;
    setResending(true);
    // Bağlantı yoksa "Gönderilemedi": rapor kayıtlı, yalnız e-posta gitmedi ("Kaydedilemedi" rapor kayboldu sandırır)
    // dil-sabit: bildirim bu sabiti kişinin diline çevirir (action-error.ts eylemMetni)
    const res = await tryAction(() => resendCashReportEmail(report.id), { offline: SEND_OFFLINE_TEXT });
    setResending(false);
    // Atılan eylem (E-51): bildirim çıktı, düğme bırakıldı
    if (!res) return;
    if (!res.ok) return void toast.error(res.error);
    if (res.data.status === "sent") toast.success(soz.cashForm.ePostaAdreseGitti2(res.data.to));
    else toast.error(res.data.error ?? soz.cashForm.ePostaGitmedi);
  }

  async function copy() {
    if (!whatsapp) return;
    if (await copyText(whatsapp.text)) toast.success(soz.cashForm.raporMetniKopyalandi);
    else toast.error(soz.cashForm.kopyalanamadi);
  }

  // Bu cihazdaki taslağın bandı (form açılınca; kayıtlı raporda "Geri yükle" Düzenle'yi açar)
  const draftTime = draft?.at ? new Intl.DateTimeFormat(dilYereli(dil), { timeZone: "Europe/Istanbul", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(draft.at)) : null;
  const draftBanner = draft ? (
    <Notice
      tone="neutral"
      live="polite"
      title={soz.cashForm.gonderilmemisKasaRaporuVar(draft.by && draft.by !== (me?.name ?? photoUi.me) ? soz.cashForm.buCihazda(draft.by) : soz.cashForm.buCihazda2)}
      text={soz.cashForm.raporuSayfaKapanmisYa(draftTime ? `${draftTime} · ` : "", longDateTR(date, dil), draftPhotos?.dropped ? ` ${droppedPhotosText(draftPhotos.dropped, dil)}` : "")}
      action={
        <span className="flex flex-wrap gap-1.5">
          <Button size="xs" onClick={restoreDraft}>
            {soz.cashForm.geriYukle}
          </Button>
          <Button size="xs" variant="ghost" onClick={forgetDraft}>
            {soz.cashForm.sil}
          </Button>
        </span>
      }
    />
  ) : null;

  if (report && !editing) {
    // AsilPOS'un otomatik raporu personelde salt okunur (yalnız fotoğraf; sayfanın kartı). Kör kasa (bulgu 0): personelin
    // AsilPOS günü raporu (otomatik ya da yöneticinin elle girdiği) sayımsız gelir (blindReport), o da salt okunur;
    // WhatsApp metni de sayımsız gelir (sayfa kurar)
    const blind = report.blind === true && !photoUi.admin;
    const staffAuto = (asilposAuto || blind) && !photoUi.admin;
    const mail = emailLine(report.emailStatus, report.emailError, recipients, dil);
    const sentAt = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" }).format(new Date(report.updatedAt));
    // Sayan gönderenden farklıysa ikisi de; eski raporlarda sayan yok (gönderen saymış sayılır)
    const who = report.countedByName && report.countedByName !== report.submittedByName ? soz.cashForm.sayanGonderen(yazarDilinde(report.countedByName, dil), yazarDilinde(report.submittedByName, dil)) : yazarDilinde(report.submittedByName, dil);
    const savedCarry = blind ? null : carryCheck(date, report.openingCash, carry);
    const savedNext = next && !blind ? carryCheck(next.date, next.openingCash, { date, amount: computeCash(report).carryOver }) : null;
    // AsilPOS'un otomatik gününde fotoğraf ↔ rapor farkı yalnız yöneticinin (sayfanın "Fotoğraf ↔ AsilPOS"u); personel görmez
    const diffs = staffPhotoDiffs(saved ? photoDiffs(saved.readings, savedFields(report), dil) : [], { admin: photoUi.admin, asilposAuto }) ?? [];
    // AsilPOS'un gün sonundan farklı yazılanlar (E-09; yalnız AsilPOS gününde, gönderimi geldiyse)
    const fromAsilpos = asilpos ? asilposDiffs(report, asilpos, dil) : [];
    const asilposOuts = asilpos ? asilposOutsCheck(asilpos.till, outsTotal, para, dil) : null;
    // Rapordan sonra eklenen kasadan çıkanlar: rapordaki tutar kendiliğinden değişmez (sayılan kasaya bağlı)
    const later = cashOuts.filter((o) => o.createdAt > report.updatedAt);
    const laterNote = later.length && Math.abs(outsAuto - report.cashOut) >= CASH_TOLERANCE ? soz.cashForm.rapordanSonraKasadanCikan(later.length, money(outsTotal), money(report.cashOut)) : null;
    // Yöneticinin dikkat etmesi gerekenler (ay listesinin rozetleri; gün açıkken liste yok): döküm açık gelir, özet söyler
    const attention = photoUi.admin
      ? reportAttention(reportFlags(report, para, { cardExtra: asilpos?.cardExtra ?? null, offDevice: asilpos?.offDevice ?? null, kasa: asilposMode ? "AsilPOS" : "Eski kasa" }, dil), para, { /* dil-sabit: kasanın kodu, sözü kasaHal yazar */
          photoDiffs: diffs.length,
          asilposDiffs: fromAsilpos.length,
          // Fişsiz çıkış (bulgu 2): ay listesinin rozetiyle ve onay kartıyla aynı hesap
          // gün sonu gelmemiş AsilPOS gününde hesaplanmaz (hareketler bekleniyor; asilposMovesPending)
          unreceipted: asilposMode && !asilpos ? 0 : unreceiptedCashOut(report.cashOut, cashOuts, asilpos?.till ?? null, date).unreceipted,
        }, dil)
      : [];
    return (
      <Card>
        <CardHeader
          icon={<ReceiptText />}
          title={soz.cashForm.kasaRaporu(reportNo(date))}
          description={`${longDateTR(date, dil)} · ${who} · ${sentAt}${report.revision > 1 ? soz.cashForm.guncellendi : ""}`}
        />
        <div className="space-y-4 px-5 pb-5">
          {/* Kör kasa: personel farkı görmez (AsilPOS'ta da görmedi); büyük satır yalnız günün alındığını söyler */}
          {blind ? <p className="text-2xl font-semibold tracking-tight text-ink">{blindText(dil).headline}</p> : <DiffHeadline diff={report.cashDiff} birim={birim} />}
          {draftBanner}
          {mail ? (
            <Notice
              tone={mail.tone === "red" ? "bad" : mail.tone === "green" ? "good" : "neutral"}
              size="sm"
              title={mail.text}
              action={
                report.emailStatus === "failed" ? (
                  <Button size="xs" variant="secondary" onClick={() => void resend()} disabled={resending}>
                    <RotateCw size={13} /> {resending ? soz.cashForm.gonderiliyor : soz.cashForm.yenidenDene}
                  </Button>
                ) : undefined
              }
            />
          ) : null}
          {saved ? <SavedPhotos photos={saved.photos} diffs={diffs} canDelete={canDeletePhoto} removal={photoRemoval} dayEndLabel={asilposPhotoLabel} birim={birim} /> : null}
          <AsilposDiffList diffs={fromAsilpos} birim={birim} />
          {asilposOuts ? <Notice tone="neutral" size="sm" title={asilposOuts.text} /> : null}
          {laterNote ? <Notice tone="neutral" size="sm" title={laterNote} /> : null}
          {staffAuto ? (
            // "AsilPOS'ta düzeltin" değil: farkı görmeyen kasiyere düzeltmeyi istemek açığı ima ederdi (bulgu 0). Elle
            // girilmiş kör raporda rakamlar AsilPOS'tan gelmedi: ayrı satır
            <p className="text-[13px] leading-5 text-ink-mute">{asilposAuto ? blindText(dil).line : blindText(dil).manualLine}</p>
          ) : null}
          {/*
            Personelin AsilPOS gününde rapor salt okunur (Düzenle ve silme isteği yok) ama metin paylaşılır (sahibin isteği,
            28 Kasım 2026): sayfa kör günde sayımsız metni verir (whatsappText blind; açılış, sayılan ve fark yok)
          */}
          {!staffAuto || whatsapp ? (
            <div className="flex flex-wrap gap-2">
              {whatsapp ? (
                <a href={whatsapp.link} target="_blank" rel="noopener noreferrer" className={buttonClass("accent", "lg")}>
                  <MessageCircle size={18} />{" "}{soz.cashForm.whatsappIleGonder}
                </a>
              ) : null}
              {whatsapp ? (
                <Button variant="secondary" size="lg" onClick={() => void copy()}>
                  <Copy size={16} />{" "}{soz.cashForm.metniKopyala}
                </Button>
              ) : null}
              {canEdit && !staffAuto ? (
                <Button variant="ghost" size="lg" onClick={edit} disabled={Boolean(ownDelete)}>
                  <Pencil size={16} />{" "}{soz.cashForm.duzenle}
                </Button>
              ) : null}
              {requests && !ownDelete && !staffAuto ? <DeleteRequestButton date={date} revision={report.revision} branchId={branchId} label={soz.cashForm.kasaRaporu2(longDateTR(date, dil))} /> : null}
            </div>
          ) : null}
          {ownDelete && canEdit ? <p className="text-[13px] leading-5 text-ink-mute">{soz.cashForm.silmeIsteginizBekliyorOnce}</p> : null}
          {locked && !staffAuto ? (
            <Notice
              tone="neutral"
              size="sm"
              title={soz.cashForm.ertesiGununRaporuGirildi}
              action={
                !ownCorrection && !ownDelete ? (
                  <Button size="xs" variant="secondary" onClick={() => propose(null)}>
                    <Pencil size={14} />{" "}{soz.cashForm.duzeltmeOner}
                  </Button>
                ) : undefined
              }
            />
          ) : null}
          {requests ? <PendingRequests own={requests.own} others={requests.others} onEdit={(c) => propose(c)} /> : null}
          {/*
            Rapor dökümü katlı: kartın üstü özet (fark, e-posta, eylemler), satır satır döküm istenince. Açılış ya da ertesi
            günün açılışı devirle tutmuyorsa ya da yöneticinin dikkat etmesi gereken bir şey varsa (Z / yazarkasa tutmuyor,
            kart farkı, fotoğraftan ya da AsilPOS'tan farklı) açık gelir ve özet adını söyler (uyarı dökümün içinde; gizlenmez)
          */}
          <details open={Boolean(savedCarry || savedNext || attention.length)} className="group/r border-t border-line pt-1">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm text-ink-soft select-none [&::-webkit-details-marker]:hidden">
              <ChevronDown size={16} aria-hidden="true" className="shrink-0 motion-safe:transition-transform group-open/r:rotate-180" />
              <span className="min-w-0 flex-1">
                <span className="font-medium text-ink">{soz.cashForm.raporDokumu}</span>{" "}{soz.cashForm.zNakit(money(report.zTotal), money(report.cash))}
                {blind ? null : soz.cashForm.sayilan(money(report.countedCash))}
                {attention.length ? <span className="font-medium text-warn"> · {attention.join(" · ")}</span> : null}
              </span>
            </summary>
            <div className="space-y-4 pt-2">
              <CashBreakdown
                // Otomatik raporun notundaki yönetici yönergesi ("AsilPOS'ta Yönetim › …") personele kısa nötr satır olur
                report={staffAuto ? { ...report, note: staffAutoNote(report.note, report, dil) } : report}
                cashOuts={cashOuts}
                carry={savedCarry}
                next={savedNext}
                audience={photoUi.admin ? "admin" : "staff"}
                okcAdmin={okcAdmin}
                kasa={asilposMode ? "AsilPOS" : "Eski kasa"} /* dil-sabit: kasanın kodu, sözü kasaHal yazar */
                cardExtra={asilpos?.cardExtra ?? null}
                offDevice={asilpos?.offDevice ?? null}
                blind={blind}
                birim={birim}
              />
              {/* Sürümler sayılanı ve farkı taşır: kör kasada personele gelmez (sayfa boş verir) */}
              {blind ? null : <CashRevisions report={report} revisions={revisions} proposedBy={proposedBy} birim={birim} />}
            </div>
          </details>
        </div>
      </Card>
    );
  }

  const kind = diffLive ? diffLive.kind : null;
  // Açılış ↔ önceki raporun devri (yazarken): tutmuyorsa turuncu kutu, Sonuç'ta satır ve zorunlu not
  const openingNum = values.openingCash.trim() ? sayiYa(tutarOku(values.openingCash)) : null;
  const liveCarry = openingNum !== null ? carryCheck(date, openingNum, carry) : null;
  const noteRequired = openingNum !== null && openingNeedsNote({ check: liveCarry, openingCash: openingNum, prevOpening: report?.openingCash ?? null, note: values.note });
  const gap = carry ? Math.max(0, daysBetween(carry.date, date) - 1) : 0;
  const paymentsOff = live && values.zTotal.trim() && Math.abs(live.paymentsDiff) >= CASH_TOLERANCE;
  const offLine = photoUi.storage ? readingOffText(photoUi.reading, photoUi.admin, dil) : null;
  const cashOutValue = values.cashOut.trim() ? sayiYa(tutarOku(values.cashOut)) : 0;
  const showCashIn = cashInOpen || Boolean(values.cashIn.trim()) || Boolean(marks.cashIn);
  const outsWarning = cashOutValue !== null ? cashOutCheck(cashOutValue, cashOuts.map((o) => o.amount), para, dil) : null;
  // Fişsiz çıkış (bulgu 2): personelde "Neye çıktı" zorunlu (geç raporda formda günün satırları yok, sunucu söyler)
  const unreceiptedLive = cashOutValue !== null ? unreceiptedCashOut(cashOutValue, cashOuts, asilpos?.till ?? null).unreceipted : 0;
  const outNoteNeeded = !photoUi.admin && !review && !isLate && unreceiptedLive >= 1;
  const latestChecks = (k: CashPhotoKind) => [...photos].reverse().find((p) => p.kind === k && p.reading?.ok)?.reading?.checks ?? [];

  /**
   * Fotoğraftan (AsilPOS'tan) gelen alanın etiketi, turuncusu ve altındaki satır. Önerinin değeri alana yazıldıysa (elle ya
   * da Kasadan çıkanlar'dan kendiliğinden) öneri çözülmüştür, görünmez
   */
  const markOf = (k: Key): Mark | undefined => {
    const m = (MARK_FIELDS as readonly string[]).includes(k) ? marks[k as MarkField] : undefined;
    if (!m?.suggest || m.suggest.kind !== "differs" || !sameValue(k as MarkField, values[k], m.suggest.photo, dil)) return m;
    return m.warn ? { ...m, suggest: null } : undefined;
  };
  // AsilPOS'tan dolan alanlara rozet basılmaz (formun başındaki bant söyler; 14 rozet ekranı dolduruyordu): yalnız
  // fotoğraftan dolan alan "Fotoğraftan"; AsilPOS'tan farklı olan turuncu ve altında AsilPOS'taki
  const labelOf = (k: Key, label: string) => {
    const m = markOf(k);
    return m?.filled !== null && m?.filled !== undefined && m.from !== "asilpos" && values[k] === m.filled ? (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        {label}
        <Badge tone="blue">{sourceText(m.from, dil).badge}</Badge>
      </span>
    ) : (
      label
    );
  };
  const hintOf = (k: Key, fallback?: ReactNode): ReactNode => {
    const m = markOf(k);
    if (!m || (!m.warn && !m.suggest)) return fallback;
    return (
      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        {m.warn ? <span className="text-warn">{m.warn}</span> : null}
        {m.suggest?.kind === "differs" ? (
          <span className="text-warn">
            {sourceText(m.suggest.from, dil).at} {shownValue(k as MarkField, m.suggest.photo, para)}
          </span>
        ) : null}
        {m.suggest && !(k === "cashOut" && m.suggest.from === "asilpos" && cashOuts.length) ? (
          <button type="button" onClick={() => takeSuggestion(k as MarkField)} className="cursor-pointer font-medium text-ink underline underline-offset-2 pointer-coarse:min-h-11">
            {sourceText(m.suggest.from, dil).take}
          </button>
        ) : null}
      </span>
    );
  };
  // AsilPOS'un gün sonu: Z no ve geliş anı (İstanbul saatiyle, sunucuda ve tarayıcıda aynı)
  const asilposZNo = asilpos?.prefill.values.zNo?.value ?? null;
  const asilposAt = asilpos
    ? new Intl.DateTimeFormat(dilYereli(dil), { timeZone: "Europe/Istanbul", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(asilpos.receivedAt))
    : null;
  const warnOf = (k: Key) => Boolean(markOf(k)?.warn || markOf(k)?.suggest || (k === "openingCash" && liveCarry));
  // Bandın satırı: dolan alan sayısı, hâlâ AsilPOS'tan farklı (turuncu) ve sayımı olmayan alanlar
  const asilposNote =
    asilposFilled === null
      ? null
      : asilposSummary(
          {
            fill: new Array<null>(asilposFilled).fill(null),
            differs: markFields.filter((k) => markOf(k)?.suggest?.from === "asilpos"),
            missing: markFields.filter((k) => markOf(k)?.warn === asilposNoCountText(dil) && !values[k].trim()),
          },
          review ? "staff" : "self",
         dil);
  // "Gün içinde çıkan"ın kaynağı panelin Kasadan çıkanlar'ı (E-35): AsilPOS'un harcama + teslimi tutmuyorsa bilgi satırı.
  // Geç rapor ve "Düzeltip onayla" formuna günün satırları gelmez (`cashOuts` boş): orada karşılaştırılmaz, yöneticinin
  // kartı kayıtlı kasadan çıkanlarla söyler (asilposHandedGap)
  const asilposOuts = asilpos && mode === "report" ? asilposOutsCheck(asilpos.till, outsTotal, para, dil) : null;
  // Fark yalnız AsilPOS'taki teslimin Kasadan çıkanlar'a girilmemesinden mi (alan fişlerin toplamında): Sonuç'ta
  // girilince farkın ne olacağı söylenir (sahte "5.000 ₺ eksik" tek başına durmasın)
  const teslimMissing =
    asilpos && asilposOuts && asilpos.till.handed > 0 && Math.abs(outsTotal - asilpos.till.spent) < 0.01 && cashOutValue !== null && Math.abs(cashOutValue - outsAuto) < 0.01
      ? asilpos.till.handed
      : null;
  // Gönderince ne olur: e-posta kapalıyken (ya da gönderim kurulmamışken) "e-posta gider" denmez, rapor WhatsApp'la
  // paylaşılır (denetim UI-05; gönderilmiş raporun kartı "E-posta kapalı" der)
  const sendHint = recipients ? soz.cashForm.gonderinceYoneticiyeEPosta : soz.cashForm.ePostaKapaliGonderdikten;

  const field = (k: MoneyKey | OkcMoneyKey, label: string, opts: OkcFieldOptions & { autoFocus?: boolean } = {}) => (
    <Field label={labelOf(k, label)} htmlFor={fid(k)} hint={hintOf(k, opts.hint)} error={errors[k]}>
      <NumberInput
        id={fid(k)}
        inputMode="decimal"
        value={values[k]}
        onChange={set(k)}
        placeholder={opts.placeholder ?? (REQUIRED.includes(k as MoneyKey) ? "0" : soz.cashForm.istegeBagli)}
        enterKeyHint="next"
        autoFocus={opts.autoFocus}
        aria-invalid={Boolean(errors[k])}
        data-warn={warnOf(k) || opts.warn || undefined}
      />
    </Field>
  );
  // Kör sayım (Tuzla): kilitlenene kadar yazılır ve "Sayımı kilitle"; sonra salt okunur, "Sayımı değiştir" nedeniyle
  const countField = (
    <div className="space-y-2">
      {countReadOnly ? (
        <Field
          label={soz.cashForm.aksamSayilanNakit}
          htmlFor={fid("countedCash")}
          error={errors.countedCash}
          hint={
            <span className="flex flex-wrap items-center gap-x-2">
              <span>
                {countLock
                  ? `${blindCountText(dil).locked} · ${countLock.by} · ${new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" }).format(new Date(countLock.at))}${countLock.changed ? soz.cashForm.degisti : ""}`
                  : soz.cashForm.kayitliRapordakiSayim}
              </span>
              {recount ? null : (
                <button
                  type="button"
                  onClick={() => setRecount({ amount: values.countedCash, reason: "", error: null })}
                  className="cursor-pointer font-medium text-ink underline underline-offset-2 pointer-coarse:min-h-11"
                >
                  {soz.cashForm.sayimiDegistir}
                </button>
              )}
            </span>
          }
        >
          <NumberInput id={fid("countedCash")} value={values.countedCash} readOnly aria-readonly="true" className="bg-panel" />
        </Field>
      ) : (
        field("countedCash", soz.cashForm.aksamSayilanNakit, { hint: soz.cashForm.cekmecedekiButunNakitKilitleyince })
      )}
      {awaitingLock ? (
        <Button size="sm" variant="secondary" onClick={lockCount} disabled={countPending || !values.countedCash.trim()} className="max-sm:w-full">
          {countPending ? soz.cashForm.kilitleniyor : soz.cashForm.sayimiKilitle}
        </Button>
      ) : null}
      {recount ? (
        <div className="space-y-2 rounded-card bg-panel p-3">
          <Field label={soz.cashForm.yeniSayim} htmlFor={fid("recount")}>
            <NumberInput
              id={fid("recount")}
              value={recount.amount}
              onChange={(e) => setRecount({ ...recount, amount: e.target.value, error: null })}
              placeholder="0"
              autoFocus
            />
          </Field>
          <Field label={soz.cashForm.nedenDegisti} htmlFor={fid("recountReason")} hint={soz.cashForm.yoneticiGorur} error={recount.error ?? undefined}>
            <Input
              id={fid("recountReason")}
              value={recount.reason}
              onChange={(e) => setRecount({ ...recount, reason: e.target.value, error: null })}
              maxLength={300}
              placeholder={soz.cashForm.orCekmeceninAltinda50(para.simge)}
              autoComplete="off"
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={saveRecount} disabled={countPending}>
              {countPending ? soz.cashForm.kaydediliyor : soz.cashForm.sayimiDegistir}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setRecount(null)} disabled={countPending}>
              {soz.cashForm.vazgec}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
  // Sayımdan sonra teslimin "Kime"si (Teslim defteri): yönetici, banka ya da elle yazılan ad
  const kimeAdmins =
    report?.handedToUserId && !handoverAdmins.some((a) => a.id === report.handedToUserId)
      ? [...handoverAdmins, { id: report.handedToUserId, name: report.handedToName ?? soz.cashForm.yonetici }]
      : handoverAdmins;
  const kimeField = (
    <div className="space-y-2">
      <Field label={soz.cashForm.kime} htmlFor={fid("handChoice")} hint={soz.cashForm.teslimEdileniKimAldi} error={handChoice === "ad" ? undefined : (handError ?? undefined)}>
        <Select
          id={fid("handChoice")}
          value={handChoice}
          onChange={(e) => {
            setHandChoice(e.target.value as HandedToChoice);
            setHandError(null);
          }}
          aria-invalid={Boolean(handError) && handChoice !== "ad"}
        >
          <option value="">{soz.cashForm.secin}</option>
          {kimeAdmins.map((a) => (
            <option key={a.id} value={`user:${a.id}`}>
              {a.name}
            </option>
          ))}
          <option value="banka">{soz.cashForm.bankaYatirildi}</option>
          <option value="ad">{soz.cashForm.baskaBiriAdiniYazin}</option>
        </Select>
      </Field>
      {handChoice === "ad" ? (
        <Field label={soz.cashForm.teslimAlaninAdi} htmlFor={fid("handName")} error={handError ?? undefined}>
          <Input
            id={fid("handName")}
            value={handName}
            onChange={(e) => {
              setHandName(e.target.value);
              setHandError(null);
            }}
            maxLength={HANDED_TO_MAX}
            placeholder={soz.cashForm.orOkanBey}
            autoComplete="off"
            aria-invalid={Boolean(handError)}
          />
        </Field>
      ) : null}
    </div>
  );
  /** Yazarkasa Z no ve fiş sayısı (sayısal metin) */
  const textField = (k: "okcZNo" | "okcReceipts", label: string, opts: OkcFieldOptions = {}) => (
    <Field label={labelOf(k, label)} htmlFor={fid(k)} hint={hintOf(k, opts.hint)} error={errors[k]}>
      <Input
        id={fid(k)}
        inputMode="numeric"
        value={values[k]}
        onChange={set(k)}
        maxLength={k === "okcZNo" ? 30 : 6}
        autoComplete="off"
        placeholder={opts.placeholder}
        aria-invalid={Boolean(errors[k])}
        data-warn={warnOf(k) || opts.warn || undefined}
      />
    </Field>
  );

  // Gönderim yüklemesi süren bir fotoğraf varken bekler (fotoğrafın kimliği yanıtla gelir); seçiciler bölüm başına
  const busy = zUp.busy || okcUp.busy;
  const latestOkc = [...photos].reverse().find((p) => p.kind === "kasa-okc" && p.reading?.ok)?.reading ?? null;
  // Z'de toplam dışı tahsilat (tutarı personele gelmez): kayıtlı raporun sunucu sütunundan ya da bu formun okumasından
  const extraTakings = report?.okcExtraTakings === true || (report?.okcOutside ?? 0) > 1 || photos.some((p) => p.kind === "kasa-okc" && p.reading?.extraTakings === true);
  // Fiş fotoğrafları tek kartta, formun başında (ModPOS Z'si ve yazarkasa Z'si; telefonda iki ayrı seçici kartların
  // içinde dağılıyordu). AsilPOS gününde ModPOS Z'si yok; gün sonu geldiyse yazarkasanın fişi sayfanın "Gün sonu
  // fotoğrafı" kartından eklenir (`dayPhotoCard`): aynı fiş için ikinci seçici çizilmez
  const formunFisleri: ("kasa-z" | "kasa-okc")[] = photoUi.storage && !proposal && !review ? [...(asilposMode ? [] : (["kasa-z"] as const)), ...(dayPhotoCard ? [] : (["kasa-okc"] as const))] : [];
  // Türkiye'nin cihazı olmayan şubede fiş fotoğrafı istenmez; eklenmiş fotoğraf görünür kalır
  const photoKinds = turkiyeCihazi ? formunFisleri : formunFisleri.filter((k) => photosOf(k).length + savedOf(k).length > 0);
  const okcKarti = turkiyeCihazi || [report, initial].some((r) => r && okcHasFigures(r));
  const photoSection = (k: "kasa-z" | "kasa-okc") => {
    const up = k === "kasa-z" ? zUp : okcUp;
    return (
      <section key={k} id={fid(k === "kasa-z" ? "z-photos" : "okc-photos")} aria-label={PHOTO_TITLE(soz)[k]} className="scroll-mt-24 space-y-2.5">
        {photoKinds.length > 1 ? <p className="text-sm font-medium text-ink">{PHOTO_TITLE(soz)[k]}</p> : null}
        <PhotoPicker onPick={(f) => void pick(k, f)} read={reading} disabled={up.busy} />
        {k === "kasa-okc" ? <p className="text-[13px] leading-5 text-ink-mute">{soz.cashForm.fisiDuzKoyunUzunsa}</p> : null}
        <PhotoStatus phase={up.phase} />
        <CardPhotos
          saved={savedOf(k)}
          photos={photosOf(k)}
          busy={up.busy}
          onRemove={removePhoto}
          onRetry={(p) => void reread(p, p.kind)}
          // ModPOS bölümünün düğmesi "kasa-pos" der (eski açık sayfa için, kasa.ts wrongDocument): bu formda Banka POS Z bölümü
          onSwitch={(p) => p.switchTo && void reread(p, p.switchTo === "kasa-pos" ? "kasa-okc" : p.switchTo)}
        />
        <ReadChecks checks={latestChecks(k)} />
        {k === "kasa-okc" && latestOkc && okcNeedsHalves(latestOkc) ? <p className="text-[13px] leading-5 text-ink-mute">{okcHalvesText(dil)}</p> : null}
      </section>
    );
  };
  const photosCard = photoKinds.length ? (
    <Card>
      <CardHeader
        icon={<Camera />}
        title={photoKinds.length > 1 ? soz.cashForm.fisFotograflari : soz.cashForm.fotografi(PHOTO_TITLE(soz)[photoKinds[0]])}
        description={
          isLate && !asilposMode
            ? soz.cashForm.gecRapordaEskiKasa
            : !reading
              ? soz.cashForm.fotografRaporlaSaklanirRakamlari
              : photoKinds.includes("kasa-okc") && !OKC_PREFILL_ENABLED
                ? photoKinds.length > 1
                  ? soz.cashForm.eskiKasaZRakamlari
                  : soz.cashForm.okunanRakamlarAlanlarinAltinda
                : soz.cashForm.cekinRakamlarBosAlanlara
        }
      />
      <div className="space-y-5 px-5 pb-5">
        {photoKinds.map(photoSection)}
        {offLine ? <p className="text-[13px] leading-5 text-ink-mute">{offLine}</p> : null}
      </div>
    </Card>
  ) : null;
  const okcMarked = (k: FormReadField) => Boolean(marks[k]?.warn || marks[k]?.suggest);
  const num = (k: MoneyKey) => (values[k].trim() ? (sayiYa(tutarOku(values[k])) ?? 0) : 0);

  // Z'nin seyrek alanları katlı (yemek kartı, online, diğer, ödenmez, indirim, fiş sayısı; geç rapor dışında Z no):
  // başlıkta dolu olanların özeti, turuncu ya da hata varsa ya da ödeme türleri toplamı tutmuyorsa kendiliğinden açık
  const zExtra = Z_EXTRA.filter((k) => !(isLate && k === "zNo"));
  const zAttention = zExtra.filter((k) => Boolean(errors[k]) || warnOf(k)).length + (paymentsOff ? 1 : 0);
  const zSummary = zExtra
    .flatMap((k) => {
      const raw = values[k].trim();
      if (!raw || raw === "0") return [];
      if (k === "zNo") return [`Z no ${raw}`];
      if (k === "receipts") return [soz.cashForm.fis(raw)];
      const n = sayiYa(tutarOku(raw));
      return [`${LABELS(soz)[k]} ${n === null ? raw : money(n)}`];
    })
    .join(" · ");
  // Ülkenin sormadığı ödeme alanı yalnız tutarı ya da işareti varken çizilir; bir kez çizilen alan silinirken kaybolmaz
  const tutarli = [...new Set([...tutarliOdemeler(report, initial, values), ...GIZLENEN_ODEMELER.filter((k) => okcMarked(k))])];
  if (tutarli.some((k) => !acilanOdemeler.includes(k))) setAcilanOdemeler([...new Set([...acilanOdemeler, ...tutarli])]);
  const gizli = gizliOdemeler(odemeler, [...acilanOdemeler, ...tutarli]);
  const zNoField = (
    <Field key="zNo" label={labelOf("zNo", "Z no")} htmlFor={fid("zNo")} hint={hintOf("zNo", isLate ? soz.cashForm.zorunlu : undefined)} error={errors.zNo}>
      <Input
        id={fid("zNo")}
        inputMode="numeric"
        value={values.zNo}
        onChange={set("zNo")}
        maxLength={30}
        autoComplete="off"
        placeholder={isLate ? undefined : soz.cashForm.istegeBagli}
        aria-invalid={Boolean(errors.zNo)}
        data-warn={warnOf("zNo") || undefined}
      />
    </Field>
  );
  // Kasayı sayan: çoğu akşam formu açan sayar; tek satır, "Değiştir" ile seçici (başkası saydıysa seçici açık)
  const meCounts = me !== null && counter === me.id && !counterOpen;
  // "Neye çıktı": fişlerden gelen kalemlerin adları kendiliğinden yazılır; elle yazılan çıkışta, adlar değiştirildiyse ya
  // da fişlerin toplamının üstüne elle tutar eklendiyse alan görünür
  const outsNote = cashOutNoteOf(cashOuts) ?? "";
  // Önceki gün nakit iadesi (KP-17a) satır değil, fişi iade belgesi: "Neye çıktı" onun için açılmaz
  const showOutNote = cashOutNoteVisible({ cashOut: cashOutValue !== null && iadeOut > 0 ? kurus(cashOutValue - iadeOut) : cashOutValue, outs: cashOuts, note: values.cashOutNote, outsNote });
  const submitLabel =
    pending || reviewPending
      ? soz.cashForm.gonderiliyor
      : busy
        ? soz.cashForm.fotografBekleniyor
        : review
          ? soz.cashForm.duzeltipOnayla
          : isLate
            ? late?.updating
              ? soz.cashForm.guncelleVeGonder
              : soz.cashForm.onayaGonder
            : proposal
              ? soz.cashForm.onayaGonder
              : report
                ? soz.cashForm.raporuGuncelle
                : soz.cashForm.raporuGonder;
  // Telefonda sonuç çubuğu: Sonuç kartı ekranın altında kaldıkça fark ve Gönder alt menünün üstünde durur (klavye
  // açıkken gizli). Yalnız günün raporunda (Onaylar'daki "Düzeltip onayla" kartında birden çok form olabilir)
  const bar = mode === "report" && resultBelow;
  // Çubuğun kısa düğmesi işlemi söyler: öneri "Onaya gönder", gönderilmiş raporun düzenlenmesi "Güncelle"
  const barLabel = pending || busy || reviewPending ? submitLabel : proposal || isLate ? soz.cashForm.onayaGonder : report ? soz.cashForm.guncelle : soz.cashForm.gonder;

  return (
    <div className="grid gap-4 lg:gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="min-w-0 space-y-4 lg:space-y-6">
        {draftBanner}
        {isLate && !review ? (
          <Notice
            tone="neutral"
            title={soz.cashForm.gecRaporYoneticiOnaylayinca(longDateTR(date, dil))}
            text={
              !asilposMode
                ? turkiyeCihazi
                  ? soz.cashForm.zRaporununFotografiVe
                  : soz.cashForm.zNoZorunluElle
                : asilpos
                  ? asilposCompared
                    ? soz.cashForm.oncekiYazdiklarinizAsilposGun
                    : soz.cashForm.rakamlarAsilposGunSonundan
                  : turkiyeCihazi
                    ? soz.cashForm.asilposBuGununSonu2
                    : soz.cashForm.asilposSonuGelmediZNo
            }
          />
        ) : null}
        {proposal ? (
          <Notice
            tone="neutral"
            title={soz.cashForm.kasaRaporuDuzeltmeOnerisi(dayMonthTR(date, dil))}
            text={
              <>
                {proposal.fromSubmit ? (
                  <span className="block">
                    {proposal.gate === "kilitli"
                      ? soz.cashForm.ertesiGununRaporuGirildi2
                      : soz.cashForm.kasaAlanlariniErtesiGun}
                  </span>
                ) : null}
                <span className="block">{soz.cashForm.yoneticiOnaylayincaRaporaIslenir2}</span>
                {proposal.dropped ? <span className="block font-medium text-ink">{droppedPhotoText(proposal.gate, dil)}</span> : null}
              </>
            }
          />
        ) : null}
        {asilpos ? (
          <div className="space-y-1.5">
            <Notice
              tone="neutral"
              title={soz.cashForm.asilposGunSonu(asilposZNo !== null ? ` · Z ${asilposZNo}` : "", asilposAt ?? "")}
              text={asilposNote ?? soz.cashForm.zVeKasaRakamlari}
              action={
                <Button size="xs" variant="secondary" onClick={fillFromAsilpos} disabled={pending}>
                  {soz.cashForm.asilposDoldur}
                </Button>
              }
            />
            {/* Doldurduktan sonra kasa eşlemesinin bilgi satırları (giren çıkandan fazla, AsilPOS'un olması gerekeni farklı) */}
            {asilposNote !== null ? <ReadChecks checks={asilpos.prefill.checks} /> : null}
          </div>
        ) : null}
        {photosCard}
        <Card>
          <CardHeader
            icon={<ReceiptText />}
            title={asilposMode ? soz.cashForm.asilposGunSonuZ : soz.cashForm.eskiKasaZRaporu}
            description={
              asilposMode
                ? asilpos
                  ? asilposCompared
                    ? soz.cashForm.yazilanRakamlarAsilposGun
                    : soz.cashForm.asilposGunSonundanDoldu
                  : soz.cashForm.asilposBuGununSonu3
                : isLate
                  ? turkiyeCihazi
                    ? soz.cashForm.zNoZorunluRakamlar
                    : soz.cashForm.zNoZorunluRakamlarElle
                  : soz.cashForm.eskiKasadaGunSonu
            }
          />
          <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2">
            {field("zTotal", soz.cashForm.toplamSatisZ, { autoFocus: !report && !photoUi.storage && !asilpos })}
            {isLate ? zNoField : null}
            {field("cash", soz.cashForm.nakit)}
            {field("card", soz.cashForm.krediBankaKarti)}
            <Fold label={soz.cashForm.digerOdemelerVeZ} summary={zSummary || zKatiOzeti(gizli, mobilPara, dil)} attention={zAttention}>
              {isLate ? null : zNoField}
              {gizli.includes("mealCard") ? null : field("mealCard", soz.cashForm.yemekKarti)}
              {gizli.includes("online") ? null : field("online", onlineEtiketi(odemeler))}
              {field("other", soz.cashForm.digerHavaleCari)}
              {/* Mobil para (Kenya): Diğer'in içindeki M-Pesa payı; raporda ve e-postada Diğer'den ayrı satır. İpucu yer
                  tutucuda (katın alanlarında ayrı ipucu satırı yok) */}
              {mobilPara ? field("mobileMoney", soz.cashForm.mobilParaMPesa, { placeholder: soz.cashForm.digerIcindekiPayIstege }) : null}
              {field("offRevenue", soz.cashForm.odenmezIkram)}
              {field("discounts", soz.cashForm.indirim)}
              <Field label={labelOf("receipts", soz.cashForm.fisSayisi)} htmlFor={fid("receipts")} hint={hintOf("receipts")}>
                <Input id={fid("receipts")} inputMode="numeric" value={values.receipts} onChange={set("receipts")} maxLength={6} autoComplete="off" placeholder={soz.cashForm.istegeBagli} data-warn={warnOf("receipts") || undefined} />
              </Field>
            </Fold>
            {paymentsOff && live ? (
              <Notice
                tone="warn"
                size="sm"
                className="sm:col-span-2"
                title={soz.cashForm.odemeTurleri(revenueWord(live, dil), money(Math.abs(live.paymentsDiff)), live.paymentsDiff > 0 ? soz.cashForm.fazla : soz.cashForm.az)}
                text={soz.cashForm.toplamlariBirTutariYanlis(money(live.paymentsTotal))}
              />
            ) : null}
          </div>
        </Card>
        <Card>
          <CardHeader icon={<Wallet />} title={soz.cashForm.kasaNakit} description={awaitingLock ? blindCountText(dil).card : soz.cashForm.cekmecedekiButunNakdiSayin} />
          <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2">
            {field("openingCash", soz.cashForm.acilisDundenDevir, {
              hint: liveCarry ? (
                <Notice
                  tone="warn"
                  size="sm"
                  risk="para"
                  live="polite"
                  className="mt-0.5"
                  title={soz.cashForm.oncekiRaporunDevriYazdiginiz(money(liveCarry.carry), dayMonthTR(liveCarry.prevDate, dil), carryDiffText(liveCarry, para, dil))}
                  text={soz.cashForm.kasayaParaKonduYa}
                  action={
                    <Button size="xs" variant="secondary" onClick={() => setValues((v) => ({ ...v, openingCash: input(liveCarry.carry) }))}>
                      {soz.cashForm.devriYaz}
                    </Button>
                  }
                />
              ) : carry ? (
                soz.cashForm.raporununDevri(dayMonthTR(carry.date, dil), gap ? soz.cashForm.aradaGunRaporYok(gap) : "")
              ) : (
                soz.cashForm.gunBasindaKasadakiNakit
              ),
            })}
            {blindOn ? countField : field("countedCash", soz.cashForm.aksamSayilanNakit)}
            {field("cashOut", soz.cashForm.gunIcindeKasadanCikan, {
              hint: cashOuts.length || iadeOut > 0 ? (
                <span className="flex flex-wrap items-center gap-x-2">
                  <span>
                    {cashOuts.length ? (
                      <>
                        {soz.cashForm.kasadanCikanlarKalem(cashOuts.length, money(outsTotal))}
                      </>
                    ) : null}
                    {iadeOut > 0 ? soz.cashForm.gunNakitIadesi(cashOuts.length ? soz.cashForm.onceki : soz.cashForm.onceki2, money(iadeOut)) : null}
                  </span>
                  {cashOuts.length > 0 && (cashOutValue === null || Math.abs(cashOutValue - outsAuto) >= 0.005) ? (
                    <button
                      type="button"
                      onClick={() => setValues((v) => ({ ...v, cashOut: input(outsAuto), cashOutNote: v.cashOutNote.trim() ? v.cashOutNote : outsNote }))}
                      className="cursor-pointer font-medium text-ink underline underline-offset-2 pointer-coarse:min-h-11"
                    >
                      {soz.cashForm.yaz}
                    </button>
                  ) : null}
                </span>
              ) : (
                soz.cashForm.kasadanOdenenHarcama
              ),
            })}
            {showOutNote ? (
              <Field
                label={soz.cashForm.neyeCikti}
                htmlFor={fid("cashOutNote")}
                hint={outNoteNeeded ? soz.cashForm.kasadanCikanlarFazlaNeye(money(unreceiptedLive)) : undefined}
                error={errors.cashOutNote}
              >
                <Input
                  id={fid("cashOutNote")}
                  value={values.cashOutNote}
                  onChange={set("cashOutNote")}
                  maxLength={200}
                  placeholder={
                    outNoteNeeded
                      ? kafe
                        ? soz.cashForm.orBuzBozukPara
                        : soz.cashForm.orBozukParaMagaza
                      : kafe
                        ? soz.cashForm.orSutBuzIstege
                        : soz.cashForm.orAciklamaMagaza
                  }
                  autoComplete="off"
                  aria-invalid={Boolean(errors.cashOutNote)}
                />
              </Field>
            ) : null}
            {showCashIn ? (
              field("cashIn", soz.cashForm.gunIcindeKasayaGiren, { hint: soz.cashForm.satisDisiBozukPara, autoFocus: cashInOpen })
            ) : (
              <p className="flex flex-wrap items-center gap-x-2 text-[13px] leading-5 sm:col-span-2">
                <button
                  type="button"
                  onClick={() => setCashInOpen(true)}
                  className="inline-flex cursor-pointer items-center gap-1 font-medium text-ink underline-offset-2 hover:underline pointer-coarse:min-h-11"
                >
                  <Plus size={14} aria-hidden="true" />{" "}{soz.cashForm.kasayaGirenEkle}
                </button>
                <span className="text-ink-mute">{soz.cashForm.bozukParaTahsilatNakit}</span>
              </p>
            )}
            {field("handedOver", soz.cashForm.sayimdanSonraTeslim, { hint: soz.cashForm.patronaYaDaBankaya })}
            {kimeShown ? kimeField : null}
            {isLate && !review && (sayiYa(tutarOku(values.handedOver)) ?? 0) > 0 ? (
              <Field label={soz.cashForm.teslimAlan} htmlFor={fid("handedTo")} hint={soz.cashForm.teslimEdileniKimAldi2} error={handedTo === "ad" ? undefined : (handedError ?? undefined)}>
                <Select
                  id={fid("handedTo")}
                  value={handedTo}
                  onChange={(e) => {
                    setHandedTo(e.target.value as HandedToChoice);
                    setHandedError(null);
                  }}
                  aria-invalid={Boolean(handedError) && handedTo !== "ad"}
                >
                  <option value="">{soz.cashForm.secin}</option>
                  {counters.map((c) => (
                    <option key={c.id} value={`user:${c.id}`}>
                      {c.name}
                    </option>
                  ))}
                  <option value="banka">{soz.cashForm.banka}</option>
                  {elleTeslim ? <option value="ad">{soz.cashForm.baskaBiriAdiniYazin}</option> : null}
                </Select>
              </Field>
            ) : null}
            {isLate && !review && handedTo === "ad" && (sayiYa(tutarOku(values.handedOver)) ?? 0) > 0 ? (
              <Field label={soz.cashForm.teslimAlaninAdi} htmlFor={fid("handedName")} error={handedError ?? undefined}>
                <Input
                  id={fid("handedName")}
                  value={handedName}
                  onChange={(e) => {
                    setHandedName(e.target.value);
                    setHandedError(null);
                  }}
                  maxLength={HANDED_TO_MAX}
                  autoComplete="off"
                  aria-invalid={Boolean(handedError)}
                />
              </Field>
            ) : null}
            {counters.length && !isLate && !review ? (
              meCounts ? (
                <p className="flex flex-wrap items-center gap-x-2 text-[13px] leading-5 sm:col-span-2">
                  <span className="text-ink-mute">
                    {soz.cashForm.kasayiSayan}{" "}<span className="font-medium text-ink">{soz.cashForm.siz(me.name)}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setCounterOpen(true)}
                    className="cursor-pointer font-medium text-ink underline underline-offset-2 pointer-coarse:min-h-11"
                  >
                    {soz.cashForm.degistir}
                  </button>
                </p>
              ) : (
                <Field label={soz.cashForm.kasayiSayan2} htmlFor={fid("counter")} hint={soz.cashForm.cekmeceyiKimSaydi}>
                  <Select id={fid("counter")} value={counter ?? ""} onChange={(e) => setCounter(e.target.value ? Number(e.target.value) : null)} autoFocus={counterOpen}>
                    {counter === null ? <option value="">{soz.cashForm.secin}</option> : null}
                    {counters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )
            ) : null}
            {outsWarning ? <Notice tone="warn" size="sm" className="sm:col-span-2" title={outsWarning} /> : null}
            {asilposOuts ? <Notice tone="neutral" size="sm" className="sm:col-span-2" title={asilposOuts.text} /> : null}
          </div>
        </Card>
        {okcKarti ? (
          <OkcCard
            birim={birim}
            values={values}
            field={field}
            textField={textField}
            yemekKarti={!gizli.includes("okcMealCard")}
            marked={(k) => okcMarked(k)}
            failed={(k) => Boolean(errors[k])}
            posPrompt={
              posPrompt ? (
                // Pencere içi istisna: iki düğme (docs/planlar/ux-sade.md Ek A 97)
                <Notice
                  tone="neutral"
                  size="sm"
                  title={soz.cashForm.buGununBirBanka(money(posPrompt.next))}
                  text={
                    <>
                      {posPrompt.unsure ? <span className="block text-warn-ink">{posPrompt.unsure}</span> : null}
                      <span className="mt-1.5 flex flex-wrap gap-2">
                        <Button size="xs" variant="secondary" onClick={() => posChoice(true)}>
                          {soz.cashForm.toplamaEkle(money(posPrompt.prev + posPrompt.next))}
                        </Button>
                        <Button size="xs" variant="ghost" onClick={() => posChoice(false)}>
                          {soz.cashForm.yerineYaz}
                        </Button>
                      </span>
                    </>
                  }
                />
              ) : null
            }
            description={
              dayPhotoCard
                ? soz.cashForm.yazarkasaninKdvDokumluZ
                : soz.cashForm.yazarkasaninKdvDokumluZ2
            }
            prevZ={prevOkcZ}
            extraTakings={extraTakings}
            day={date}
            audience={photoUi.admin ? "admin" : "staff"}
            kasa={asilposMode ? "AsilPOS" : "Eski kasa"} /* dil-sabit: kasanın kodu, sözü kasaHal yazar */
            modpos={
              values.card.trim()
                ? { zTotal: num("zTotal"), cash: num("cash"), card: num("card"), mealCard: num("mealCard"), online: num("online"), other: num("other"), cardExtra: asilpos?.cardExtra ?? null, offDevice: asilpos?.offDevice ?? null }
                : null
            }
          />
        ) : null}
      </div>
      <div ref={resultRef} className="space-y-4 xl:sticky xl:top-4 xl:self-start">
        <Card>
          <CardHeader
            icon={<Calculator />}
            title={soz.cashForm.sonuc}
            description={
              review
                ? soz.cashForm.sizinDegerlerinizPersonelinGirdigi(longDateTR(date, dil))
                : isLate
                  ? soz.cashForm.onayaGiderYoneticiOnaylayinca(longDateTR(date, dil))
                  : proposal
                    ? soz.cashForm.onerininSonucuRaporOnaya(longDateTR(date, dil))
                    : sendHint
            }
          />
          <div className="space-y-3 px-5 pb-5">
            {awaitingLock ? (
              <p className="text-sm text-ink-mute">{blindCountText(dil).result}</p>
            ) : live ? (
              <>
                <DiffHeadline diff={live.cashDiff} live birim={birim} />
                {teslimMissing !== null ? (
                  <Notice
                    tone="neutral"
                    size="sm"
                    title={soz.cashForm.asilposTeslimKasadanCikanlar(money(teslimMissing), diffText(kurus(live.cashDiff + teslimMissing), para, dil))}
                  />
                ) : null}
                <div className="divide-y divide-line text-sm">
                  <p className="flex justify-between py-1.5">
                    <span className="text-ink-mute">{soz.cashForm.olmasiGereken}</span>
                    <span className="tabular">{money(live.expectedCash)}</span>
                  </p>
                  <p className="flex justify-between py-1.5">
                    <span className="text-ink-mute">{soz.cashForm.ertesiGuneDevir}</span>
                    <span className="tabular">{money(live.carryOver)}</span>
                  </p>
                  {liveCarry ? <p className="py-1.5 text-warn">{soz.cashForm.acilisDevirden(carryDiffText(liveCarry, para, dil))}</p> : null}
                </div>
              </>
            ) : (
              <p className="text-sm text-ink-mute">{soz.cashForm.nakitSatisAcilisVe}</p>
            )}
            <Field
              label={soz.cashForm.not}
              htmlFor={fid("note")}
              hint={
                noteRequired && proposal
                  ? soz.cashForm.acilisDevirleTutmuyorBos
                  : noteRequired
                    ? soz.cashForm.acilisDevirleTutmuyorNedenini
                    : kind && kind !== "even"
                      ? soz.cashForm.farkVarNedeniniKisaca
                      : undefined
              }
              className={(kind && kind !== "even" && !values.note.trim()) || noteRequired ? "[&_label]:text-warn" : undefined}
            >
              <Textarea id={fid("note")} value={values.note} onChange={set("note")} rows={3} maxLength={1000} placeholder={noteRequired || (kind && kind !== "even") ? undefined : soz.cashForm.istegeBagli} />
            </Field>
            {proposal ? (
              <Field label={soz.cashForm.nedenDuzeltiyorsunuz} htmlFor={fid("reason")} hint={soz.cashForm.yoneticiGorurOnaylayincaRapora} error={reasonError ?? undefined} className={reasonError ? undefined : "[&_label]:text-warn"}>
                <Textarea
                  id={fid("reason")}
                  value={reason}
                  onChange={(e) => {
                    setReason(e.target.value);
                    setReasonError(null);
                  }}
                  rows={3}
                  maxLength={500}
                  placeholder={soz.cashForm.orTeslimEdilenYanlis}
                />
              </Field>
            ) : null}
            {isLate && !review ? (
              <Field label={soz.cashForm.nedenGecGiriliyor} htmlFor={fid("reason")} hint={soz.cashForm.yoneticiGorurBaskaBiri} error={reasonError ?? undefined} className={reasonError ? undefined : "[&_label]:text-warn"}>
                <Textarea
                  id={fid("reason")}
                  value={lateReason}
                  onChange={(e) => {
                    setLateReason(e.target.value);
                    setReasonError(null);
                  }}
                  rows={3}
                  maxLength={300}
                  placeholder={soz.cashForm.orAksamSistemKapaliydi}
                />
              </Field>
            ) : null}
            <Button size="lg" className="w-full" onClick={submit} disabled={pending || busy || reviewPending}>
              <Send size={16} /> {submitLabel}
            </Button>
            {report ? (
              <Button
                variant="ghost"
                className="w-full"
                onClick={() => {
                  setProposal(null);
                  setEditing(false);
                }}
                disabled={pending}
              >
                {soz.cashForm.vazgec}
              </Button>
            ) : onCancel ? (
              <Button
                variant="ghost"
                className="w-full"
                onClick={() => {
                  // Vazgeç yazılanları bırakır: taslak da silinir
                  forgetDraft();
                  onCancel();
                }}
                disabled={pending || reviewPending}
              >
                {soz.cashForm.vazgec}
              </Button>
            ) : null}
          </div>
        </Card>
      </div>
      {bar ? (
        // data-bottom-bar: bildirimler çubuğun ve Gönder'in üstüne binmez, telefonda üstte çıkar (toast-layout.ts)
        <div
          data-bottom-bar
          className="no-print pointer-events-none fixed inset-x-0 bottom-[calc(var(--mobile-nav-h,0px)+0.5rem)] z-30 flex justify-center pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))] in-data-[keyboard=open]:hidden lg:left-[17.5rem] xl:hidden">
          <div
            role="region"
            aria-label={soz.cashForm.kasaFarkiVeGonderme}
            className="pointer-events-auto flex w-full max-w-2xl items-center gap-3 rounded-card bg-surface py-2 pr-2 pl-4 shadow-[0_12px_40px_rgba(0,0,0,0.14)] ring-1 ring-line-strong"
          >
            <p className="min-w-0 flex-1 truncate text-sm">
              {diffLive ? (
                <span className={cn("font-semibold tabular", kind === "short" ? "text-bad" : kind === "over" ? "text-warn" : "text-good")}>{diffText(diffLive.cashDiff, para, dil)}</span>
              ) : (
                <span className="text-ink-mute">{awaitingLock ? blindCountText(dil).bar : soz.cashForm.kasaFarkiSayimdanSonra}</span>
              )}
            </p>
            <Button size="lg" onClick={submit} disabled={pending || busy || reviewPending}>
              <Send size={16} /> {barLabel}
            </Button>
          </div>
        </div>
      ) : null}
      {/* Gönderilmemiş rapordan çıkış (menü, alt çubuk, gün çipi, şube seçici): önce sorulur. Başka güne ya da şubeye
          geçilince taslak silinir, başka sayfaya gidilince bu cihazda kalır (dönünce geri yüklenir) */}
      <ConfirmDialog
        open={leaveHref !== null}
        onClose={() => setLeaveHref(null)}
        onConfirm={() => {
          const href = leaveHref;
          setLeaveHref(null);
          if (!href) return;
          if (leaveDropsDraft(href, date, businessDate())) forgetDraft();
          router.push(href);
        }}
        title={soz.cashForm.gonderilmemisKasaRaporuVar2}
        {...leaveText}
      />
    </div>
  );
}

/** Fotoğraf bölümlerinin adı (Fiş fotoğrafları kartında; tek bölümse kartın başlığı) */
const PHOTO_TITLE = (soz: typeof kasaFormMetin.tr) => ({ "kasa-z": soz.cashForm.eskiKasaZRaporu, "kasa-okc": soz.cashForm.yazarkasaZRaporu } as const);

/** Z kartının katlı alanları (geç raporda Z no zorunlu, katın dışında) */
const Z_EXTRA = ["zNo", "mealCard", "online", "other", "mobileMoney", "offRevenue", "discounts", "receipts"] as const satisfies readonly Key[];
