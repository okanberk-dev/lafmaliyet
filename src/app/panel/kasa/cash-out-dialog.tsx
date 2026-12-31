"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useIsYeri } from "@/components/panel/is-yeri";
import { PhotoStatus, PhotoThumb, ReadError, type PhotoPhase } from "@/components/panel/photo-picker";
import { PhotoViewer } from "@/components/panel/photo-viewer";
import { tryAction, useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, NumberInput, Select, Textarea } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { type CashOutOp, cashOutRequestText } from "@/lib/cash-out-requests";
import { CASH_OUT_UNDO_TOAST_MS, cashOutShortLabel, cashOutWritesExpense, supplierNameHint, type CashOutDocType, type CashOutKind } from "@/lib/cash-outs";
import { asilposCashOutText } from "@/lib/asilpos/cash-moves";
import type { PhotoUploadResponse } from "@/lib/photo-read/reading";
import type { ReceiptCheck, ReceiptField, ReceiptReading } from "@/lib/photo-read/receipt";
import { kesirAsar } from "@/lib/para";
import { paraMetin } from "@/lib/para-metin";
import { photoCaption } from "@/lib/photo-rules";
import { longDateTR } from "@/lib/reminders";
import { requestCashOutChange } from "@/server/actions/cash-out-requests";
import { deleteCashOut, restoreCashOut, saveCashOut } from "@/server/actions/cash-outs";
import type { CashOutCategory, CashOutView } from "@/server/data/cash-outs";

import { newClientKey } from "./cash-requests";
import { CheckNotices } from "./check-notices";
import { useKasaParasi } from "./kasa-parasi";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import type { Dil } from "@/lib/dil";
import { belirsizMi, ortakBicim, sayiYa } from "@/lib/dil/ortak-bicim";
import { belirsizSozu } from "@/lib/dil/sayi-metin";
import { taslakSayisi } from "@/lib/dil/taslak-sayi";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { kayitliKategori } from "@/lib/harcama-kayit-metin";
import { kasaCikanMetin } from "./cikan-metin";

/** Pencerenin taslağı (metin alanları formdaki gibi) */
interface Draft {
  kind: CashOutKind;
  amount: string;
  store: string;
  description: string;
  receiptDate: string;
  vat: string;
  categoryId: string;
  /** Yöneticinin anahtarı */
  toExpenses: boolean;
  docType: CashOutDocType;
  receiptNo: string | null;
}

type DraftField = "amount" | "store" | "description" | "receiptDate" | "vat" | "categoryId";

function draftOf(line: CashOutView | null, kind: CashOutKind, dil: Dil): Draft {
  const { sayiGirdisi: amountText } = ortakBicim(dil);
  if (!line) return { kind, amount: "", store: "", description: "", receiptDate: "", vat: "", categoryId: "", toExpenses: true, docType: "yok", receiptNo: null };
  return {
    kind: line.kind,
    amount: amountText(line.amount),
    store: line.store ?? "",
    description: line.description ?? "",
    receiptDate: line.receiptDate ?? "",
    vat: amountText(line.vat),
    categoryId: line.categoryId ? String(line.categoryId) : "",
    toExpenses: line.expenseEntryId !== null,
    docType: line.docType,
    receiptNo: line.receiptNo,
  };
}

/** Fiş okumasının taslağa uygulanışı: yalnız boş alanlar dolar */
function applyReceipt(d: Draft, r: ReceiptReading, admin: boolean, dil: Dil): { draft: Draft; filled: Partial<Record<DraftField, string>> } {
  const { sayiGirdisi: amountText } = ortakBicim(dil);
  const filled: Partial<Record<DraftField, string>> = {};
  const next = { ...d };
  const put = (k: DraftField, v: string | null) => {
    if (v && !next[k].trim()) {
      next[k] = v;
      filled[k] = v;
    }
  };
  put("amount", r.values.amount !== null ? amountText(r.values.amount) : null);
  put("store", r.values.store);
  put("description", r.values.summary);
  put("receiptDate", r.values.receiptDate);
  put("vat", r.values.vat !== null ? amountText(r.values.vat) : null);
  put("categoryId", r.values.categoryId !== null ? String(r.values.categoryId) : null);
  next.docType = r.docType;
  next.receiptNo = next.receiptNo ?? r.values.receiptNo;
  if (admin) next.toExpenses = r.toExpensesDefault;
  return { draft: next, filled };
}

export type CashOutDialogMode = { mode: "photo" } | { mode: "plain" } | { mode: "edit"; line: CashOutView };

/**
 * Personelin istek kipi (yöneticinin onayına gider): kapanmış gün ("locked"), açık günde yöneticinin kategorisindeki
 * satır ("admin") ya da dünden eski güne ekleme ("old"). `pendingOp`: kişinin bu satır için bekleyen isteği
 */
export interface CashOutRequestMode {
  reason: "locked" | "admin" | "old";
  pendingOp?: CashOutOp | null;
}

const REQUEST_INFO = (m: typeof kasaCikanMetin.tr, dil: Dil): Record<CashOutRequestMode["reason"], string> => ({
  locked: cashOutRequestText(dil).lockedDay,
  admin: cashOutRequestText(dil).adminLine,
  old: m.cashOutDialog.eskiBirGuneEkleme,
});

/**
 * Kasadan çıkan: fişin fotoğrafından okunan (ya da elle yazılan) tutar, yer, ne alındı, tarih, KDV ve kategori.
 * Okuma yalnız boş alanları doldurur ("Fişten" rozeti); denetimler altta, turuncu olanlar alanı da işaretler. Kaydet'e
 * basılmadan hiçbir şey yazılmaz. Yönetici "Aylık harcamalar'a da yaz"ı seçer; personelin yeni fişi kurala göre
 * yazılır (fatura ve e-Arşiv hayır), düzeltmesi kaydı açmaz ve silmez (cashOutWritesExpense). Kaydı yöneticinin
 * kategorisindeki satırı personel silemez, kategorisini ve türünü değiştiremez. Telefonda alttan açılan sayfa; içinde
 * sayfa değişmez.
 */
export function CashOutDialog({
  open,
  mode,
  date,
  categories,
  admin,
  me,
  request = null,
  phase,
  uploaded,
  onRetry,
  onClose,
  supplierNames = [],
  branchId = null,
}: {
  open: boolean;
  mode: CashOutDialogMode;
  date: string;
  /** Kartın kasası: yeni satır ve ekleme isteği bu şubeye gider, gönderim anındaki seçime değil (docs/SUBE.md) */
  branchId?: string | null;
  categories: CashOutCategory[];
  admin: boolean;
  me: string;
  /** Personel: değişiklik yöneticinin onayına gider ("Onaya gönder") */
  request?: CashOutRequestMode | null;
  /** Fotoğrafın yükleme / okuma aşaması (yalnız "photo") */
  phase: PhotoPhase;
  uploaded: PhotoUploadResponse | null;
  onRetry: (photoId: number) => void;
  onClose: () => void;
  /** Tedarikçilerin adları: fişsiz alışverişin Yer'i bir tedarikçiyse "Teslim · ödeme" ipucu (§8) */
  supplierNames?: string[];
}) {
  const dil = useDil();
  const m = useMetin(kasaCikanMetin);
  // Örnekler mağazada kafeye özgü sözle yazılmaz (docs/DIL.md › Mağazanın sözü)
  const kafe = useIsYeri() === "kafe";
  const { tutarOku } = ortakBicim(dil);
  const para = useKasaParasi();
  const { money } = para;
  const line = mode.mode === "edit" ? mode.line : null;
  // AsilPOS'un kasa hareketinden gelen satır (Faz 3): tutar, tür ve gün AsilPOS'tan (sunucu da reddeder), silinmez
  const fromAsilpos = line?.asilposId != null;
  const [draft, setDraft] = useState<Draft>(() => draftOf(line, "harcama", dil));
  const [filled, setFilled] = useState<Partial<Record<DraftField, string>>>({});
  const [applied, setApplied] = useState<number | null>(null);
  const [reading, setReading] = useState<ReceiptReading | null>(null);
  const [viewer, setViewer] = useState<{ id: number; caption: string } | null>(null);
  const [pending, start] = useActionTransition();
  // İstek kipi: yöneticiye not ve çift dokunuşa karşı istemci anahtarı (pencere başına)
  const [note, setNote] = useState("");
  const [clientKey] = useState(newClientKey);

  // Pencere açıkken dil değişti: yazılmış tutar ve KDV (ve "Fişten" rozetinin karşılaştırdığı yazım) yeni dile çevrilir
  const cevriliyor = useYazimDili(dil, (yazildigi) => {
    const cevir = <T extends { amount?: string; vat?: string }>(d: T): T => ({
      ...d,
      ...(d.amount === undefined ? {} : { amount: taslakSayisi(d.amount, yazildigi, dil) }),
      ...(d.vat === undefined ? {} : { vat: taslakSayisi(d.vat, yazildigi, dil) }),
    });
    setDraft(cevir(draft));
    setFilled(cevir(filled));
  });

  // Okuma gelince (yükleme pencere açıkken biter) taslağa bir kez uygulanır; o arada yazılanlar kalır
  const fresh = uploaded && uploaded.reading?.kind === "fis" ? uploaded.reading : null;
  const freshKey = uploaded ? uploaded.photo.id * 10 + (fresh ? 1 : 0) : null;
  if (!cevriliyor && freshKey !== null && freshKey !== applied) {
    setApplied(freshKey);
    if (fresh) {
      setReading(fresh.ok ? fresh : null);
      if (fresh.ok) {
        const r = applyReceipt(draft, fresh, admin, dil);
        setDraft(r.draft);
        setFilled((f) => ({ ...f, ...r.filled }));
      }
    } else {
      setDraft((d) => ({ ...d, docType: d.docType === "yok" ? "fis" : d.docType }));
    }
  }

  const photoId = line ? line.photoId : (uploaded?.photo.id ?? null);
  const withPhoto = photoId !== null || mode.mode === "photo";
  const harcama = draft.kind === "harcama";
  const docInvoice = draft.docType === "fatura" || draft.docType === "e_arsiv";
  // Faturalı diye girilmiş satır fişe düzeltilince kategori sorulur (satır faturasını hâlâ bekliyorsa sunucu kaydı açar)
  const writes = cashOutWritesExpense({
    admin,
    mode: line ? "edit" : "new",
    kind: draft.kind,
    docType: draft.docType,
    requested: draft.toExpenses,
    hasExpense: line?.expenseEntryId != null,
    prevDocType: line?.docType ?? null,
    asilposAwaitingCategory: line?.asilposAwaitingCategory === true,
  });
  // Kaydı yöneticinin kategorisinde (personelin listesinde yok): personel tutarı düzeltir, silemez ve taşıyamaz
  const locked = !admin && line !== null && line.expenseEntryId !== null && !categories.some((c) => c.id === line.categoryId);
  // İstekte kategori değiştirilmez (yönetici onayda seçer); kapanmış günün fişi personele görünmez
  const categoryFixed = locked || (request !== null && line !== null);
  const hidePhoto = request?.reason === "locked" && line !== null;
  // Fişsiz alışverişin Yer'i bir tedarikçinin adı: borç ödemesi olabilir (ad listesi borca göre süzülmez; R9d)
  const supplierHint = !withPhoto && !locked && !fromAsilpos && draft.kind === "harcama" && draft.docType === "yok" ? supplierNameHint(draft.store, supplierNames) : null;
  const checks: ReceiptCheck[] = reading?.checks ?? [];
  const warnFields = new Set<ReceiptField>(checks.filter((c) => c.level === "warn").flatMap((c) => c.fields));
  const suggested = reading && reading.confidence.categoryId === "high" ? categories.find((c) => c.id === reading.values.categoryId) : undefined;
  // Personel listede olmayan (yöneticinin seçtiği) kategoriyi değiştirmeden kaydedebilsin; adı personele gelmez
  const options =
    line?.categoryId && !categories.some((c) => c.id === line.categoryId)
      ? [...categories, { id: line.categoryId, name: line.categoryName ?? m.cashOutDialog.yoneticininSectigiKategori, section: "" }]
      : categories;

  const set = (k: DraftField) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const chip = (k: DraftField, label: string) =>
    filled[k] !== undefined && draft[k] === filled[k] ? (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        {label}
        <Badge tone="blue">{m.cashOutDialog.fisten}</Badge>
      </span>
    ) : (
      label
    );
  const warn = (k: ReceiptField) => (warnFields.has(k) ? true : undefined);

  function save() {
    const okunan = tutarOku(draft.amount);
    const amount = sayiYa(okunan);
    if (amount === null || amount <= 0) return void (toast.error(belirsizMi(okunan) ? belirsizSozu(draft.amount, dil) : m.cashOutDialog.tutariYazinOr412), document.getElementById("co-amount")?.focus()); // uyari-kodsuz: form
    if (kesirAsar(amount, para)) return void (toast.error(paraMetin(dil).kesirsizTutar), document.getElementById("co-amount")?.focus()); // uyari-kodsuz: form
    const okunanKdv = draft.vat.trim() ? tutarOku(draft.vat) : null;
    const vat = sayiYa(okunanKdv);
    if (draft.vat.trim() && (vat === null || vat < 0)) return void (toast.error(belirsizMi(okunanKdv) ? belirsizSozu(draft.vat, dil) : m.cashOutDialog.kdvTutarOlarakYazin), document.getElementById("co-vat")?.focus()); // uyari-kodsuz: form
    if (writes && !draft.categoryId) return void (toast.error(m.cashOutDialog.kategoriSecin), document.getElementById("co-cat")?.focus()); // uyari-kodsuz: form
    if (request) return send(amount, vat);
    start(async () => {
      const res = await saveCashOut({
        id: line?.id ?? null,
        date,
        kind: draft.kind,
        amount,
        store: draft.store,
        description: draft.description,
        receiptDate: harcama && draft.receiptDate ? draft.receiptDate : null,
        receiptNo: harcama ? draft.receiptNo : null,
        vat: harcama ? vat : null,
        docType: harcama ? (photoId ? (draft.docType === "yok" ? "fis" : draft.docType) : draft.docType) : "yok",
        categoryId: writes && draft.categoryId ? Number(draft.categoryId) : null,
        toExpenses: admin ? draft.toExpenses && harcama : writes,
        photoId,
        branchId,
      });
      if (!res.ok) return void toast.error(res.error, { duration: 10_000 });
      const label = cashOutShortLabel({ kind: draft.kind, amount, store: draft.store.trim() || null, description: draft.description.trim() || null }, dil);
      toast.success(`${line ? m.cashOutDialog.duzeltildi : m.cashOutDialog.eklendi}: ${label} · ${money(amount)}${res.data.expenseId ? m.cashOutDialog.aylikHarcamalarYazildi : ""}`);
      onClose();
    });
  }

  /** İstek kipi: satırı ya da değişikliği yöneticinin onayına gönderir (hiçbir şey yazılmaz) */
  function send(amount: number, vat: number | null) {
    const lineInput = {
      kind: draft.kind,
      amount,
      store: draft.store,
      description: draft.description,
      receiptDate: harcama && draft.receiptDate ? draft.receiptDate : null,
      receiptNo: harcama ? draft.receiptNo : null,
      vat: harcama ? vat : null,
      docType: harcama ? (photoId ? (draft.docType === "yok" ? "fis" : draft.docType) : draft.docType) : ("yok" as const),
      categoryId: line ? (line.categoryId ?? null) : writes && draft.categoryId ? Number(draft.categoryId) : null,
      photoId,
    };
    start(async () => {
      const res = await requestCashOutChange({ op: line ? "duzelt" : "ekle", date: line ? null : date, cashOutId: line?.id ?? null, line: lineInput, message: note, branchId, clientKey });
      if (!res.ok) return void toast.error(res.error, { duration: 10_000 });
      const label = cashOutShortLabel({ kind: draft.kind, amount, store: draft.store.trim() || null, description: draft.description.trim() || null }, dil);
      toast.success(m.cashOutDialog.onayaGonderildi(label, money(amount)), { description: m.cashOutDialog.yoneticiOnaylayincaKasayaIslenir });
      onClose();
    });
  }

  /** İstek kipi: satırın silinmesini ister */
  function askDelete() {
    if (!line) return;
    start(async () => {
      const res = await requestCashOutChange({ op: "sil", date: null, cashOutId: line.id, line: null, message: note, branchId, clientKey });
      if (!res.ok) return void toast.error(res.error, { duration: 10_000 });
      toast.success(m.cashOutDialog.silmeIstegiGonderildi(cashOutShortLabel(line, dil), money(line.amount)), { description: m.cashOutDialog.yoneticiSileneKadarSatir });
      onClose();
    });
  }

  function remove() {
    if (!line) return;
    start(async () => {
      const res = await deleteCashOut(line.id);
      if (!res.ok) return void toast.error(res.error);
      onClose();
      toast.success(m.cashOutDialog.silindi(cashOutShortLabel(line, dil), money(line.amount)), {
        duration: CASH_OUT_UNDO_TOAST_MS,
        action: {
          label: m.cashOutDialog.geriAl,
          onClick: () =>
            void tryAction(() => restoreCashOut(res.data.undo)).then((r) => {
              if (!r) return;
              if (!r.ok) toast.error(r.error);
              else toast.success(m.cashOutDialog.geriAlindi(cashOutShortLabel(line, dil), money(line.amount)));
            }),
        },
      });
    });
  }

  const busyPhoto = phase.kind === "scanning" || phase.kind === "compressing" || phase.kind === "uploading" || phase.kind === "reading";
  const caption = photoId ? photoCaption("fis", line?.createdAt ?? new Date().toISOString(), line?.createdByName ?? me, undefined, undefined, dil) : "";

  return (
    <Dialog
      open={open}
      onClose={() => !pending && onClose()}
      title={request ? (line ? m.cashOutDialog.duzeltmeIste : m.cashOutDialog.eklemeIste) : line ? m.cashOutDialog.kasadanCikaniDuzelt : m.cashOutDialog.kasadanCikan}
      description={request && !line && request.reason === "old" ? longDateTR(date, dil) : undefined}
      footerStartOnPhone={request ? "body" : "footer"}
      footerStart={
        request && line && !fromAsilpos ? (
          <Button variant="ghost" className="text-bad" onClick={askDelete} disabled={pending}>
            <Trash2 size={15} />{" "}{m.cashOutDialog.silinmesiniIste}
          </Button>
        ) : line && !locked && !fromAsilpos ? (
          <Button variant="ghost" className="text-bad" onClick={remove} disabled={pending}>
            <Trash2 size={15} />{" "}{m.cashOutDialog.sil}
          </Button>
        ) : undefined
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            {m.cashOutDialog.vazgec}
          </Button>
          <Button onClick={save} disabled={pending || busyPhoto}>
            {pending ? (request ? m.cashOutDialog.gonderiliyor : m.cashOutDialog.kaydediliyor) : busyPhoto ? m.cashOutDialog.fotografBekleniyor : request ? m.cashOutDialog.onayaGonder : m.cashOutDialog.kaydet}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {request ? (
          <Notice
            tone="neutral"
            size="sm"
            title={`${REQUEST_INFO(m, dil)[request.reason]}${request.pendingOp ? m.cashOutDialog.isteginizBekliyorYeniden(request.pendingOp === "sil" ? m.cashOutDialog.silme : m.cashOutDialog.duzeltme) : ""}`}
          />
        ) : null}
        {withPhoto ? (
          <div className="space-y-2">
            {photoId && !hidePhoto ? <PhotoThumb id={photoId} caption={caption} onOpen={() => setViewer({ id: photoId, caption })} /> : null}
            <PhotoStatus phase={phase} />
            {uploaded?.readError ? <ReadError message={uploaded.readError} onRetry={uploaded.canRetry ? () => onRetry(uploaded.photo.id) : undefined} busy={busyPhoto} /> : null}
            {fresh && !fresh.ok && fresh.error ? <p className="text-[13px] leading-5 text-bad">{fresh.error}</p> : null}
            {/* İstekte fişli satırın türü salt okunur (fişli satır alışveriştir; fiş bu yoldan değişmez) */}
            {request && line ? <p className="text-[13px] text-ink-mute">{m.cashOutDialog.neIcin(draft.kind === "harcama" ? m.cashOutDialog.alisveris : m.cashOutDialog.teslimOdeme)}</p> : null}
          </div>
        ) : locked && !request ? null : fromAsilpos ? (
          <p className="text-[13px] text-ink-mute">{m.cashOutDialog.neIcinAsilpos(draft.kind === "harcama" ? m.cashOutDialog.alisveris : m.cashOutDialog.teslimOdeme)}</p>
        ) : (
          <Field label={m.cashOutDialog.neIcin2} hint={m.cashOutDialog.tedarikcininSoforuneVerilenBorc}>
            <Segmented<CashOutKind>
              label={m.cashOutDialog.neIcin2}
              stretch
              value={draft.kind}
              onChange={(v) => setDraft((d) => ({ ...d, kind: v }))}
              options={[
                { value: "harcama", label: m.cashOutDialog.alisveris },
                { value: "teslim", label: m.cashOutDialog.teslimOdeme },
              ]}
            />
          </Field>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={chip("amount", m.cashOutDialog.tutar(para.simge))} htmlFor="co-amount">
            <NumberInput id="co-amount" value={draft.amount} onChange={set("amount")} placeholder="0" enterKeyHint="next" data-warn={warn("amount")} readOnly={fromAsilpos} disabled={fromAsilpos} />
          </Field>
          <Field label={chip("store", harcama ? m.cashOutDialog.yer : m.cashOutDialog.kime)} htmlFor="co-store">
            <Input id="co-store" value={draft.store} onChange={set("store")} maxLength={60} placeholder={harcama ? (kafe ? m.cashOutDialog.orMigros : m.cashOutDialog.orYerMagaza) : kafe ? m.cashOutDialog.orPatronaBankayaTedarikciye : m.cashOutDialog.orKimeMagaza} autoComplete="off" data-warn={warn("store")} />
          </Field>
          {supplierHint ? (
            <Notice
              tone="neutral"
              size="sm"
              className="sm:col-span-2"
              title={m.cashOutDialog.tedarikcimiz(supplierHint)}
              text={m.cashOutDialog.borcOdemesiyseTeslimOdeme}
              action={
                <Button size="xs" variant="secondary" onClick={() => setDraft((d) => ({ ...d, kind: "teslim" }))}>
                  {m.cashOutDialog.teslimOdemeCevir}
                </Button>
              }
            />
          ) : null}
          <Field label={chip("description", harcama ? m.cashOutDialog.neAlindi : m.cashOutDialog.aciklama)} htmlFor="co-desc" className="sm:col-span-2">
            <Input id="co-desc" value={draft.description} onChange={set("description")} maxLength={200} placeholder={harcama ? (kafe ? m.cashOutDialog.orSutBuz : m.cashOutDialog.orAciklamaMagaza) : m.cashOutDialog.istegeBagli} autoComplete="off" data-warn={warn("summary")} />
          </Field>
          {withPhoto && harcama ? (
            <>
              <Field label={chip("receiptDate", m.cashOutDialog.fisTarihi)} htmlFor="co-date">
                <Input id="co-date" type="date" value={draft.receiptDate} onChange={set("receiptDate")} data-warn={warn("receiptDate")} />
              </Field>
              <Field label={chip("vat", m.cashOutDialog.kdv(para.simge))} htmlFor="co-vat" hint={m.cashOutDialog.fistekiToplamKdvMuhasebe}>
                <NumberInput id="co-vat" value={draft.vat} onChange={set("vat")} placeholder={m.cashOutDialog.istegeBagli} data-warn={warn("vat")} />
              </Field>
            </>
          ) : null}
          {harcama && admin ? (
            <div className="sm:col-span-2">
              <Switch checked={draft.toExpenses} onChange={(v) => setDraft((d) => ({ ...d, toExpenses: v }))} label={m.cashOutDialog.aylikHarcamalarDaYaz} showText onText={m.cashOutDialog.aylikHarcamalarDaYaz} offText={m.cashOutDialog.aylikHarcamalarYazilmaz} />
            </div>
          ) : null}
          {writes ? (
            <Field label={chip("categoryId", m.cashOutDialog.kategori)} htmlFor="co-cat" hint={suggested ? m.cashOutDialog.onerilen(kayitliKategori(suggested.name, dil)) : undefined} className="sm:col-span-2">
              <Select id="co-cat" value={draft.categoryId} onChange={set("categoryId")} disabled={categoryFixed} data-warn={warn("categoryId")}>
                <option value="">{m.cashOutDialog.kategoriSecin}</option>
                {options.map((c) => (
                  <option key={c.id} value={c.id}>
                    {kayitliKategori(c.name, dil)}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
        </div>
        {harcama && !admin && !writes && docInvoice ? (
          <Notice tone="neutral" size="sm" title={m.cashOutDialog.faturaOlduguIcinAylik} />
        ) : null}
        {locked && !request ? (
          <Notice tone="neutral" size="sm" title={m.cashOutDialog.buSatirYoneticininHarcama} text={m.cashOutDialog.silmekIcinYoneticiyeHaber} />
        ) : null}
        {fromAsilpos ? <Notice tone="neutral" size="sm" title={m.cashOutDialog.asilposGeldi} text={asilposCashOutText(dil).hint} /> : null}
        {request ? (
          <Field label={m.cashOutDialog.yoneticiyeNot} htmlFor="co-note" hint={m.cashOutDialog.istegeBagliNedenEklendigini}>
            <Textarea id="co-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={200} />
          </Field>
        ) : null}
        <CheckNotices checks={checks} max={5} />
      </div>
      <PhotoViewer photo={viewer} onClose={() => setViewer(null)} />
    </Dialog>
  );
}
