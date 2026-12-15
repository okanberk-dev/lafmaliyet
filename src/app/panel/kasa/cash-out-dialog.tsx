"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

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
import { parseNumberTR } from "@/lib/calc/expr";
import { CASH_OUT_REQUEST_TEXT, type CashOutOp } from "@/lib/cash-out-requests";
import { CASH_OUT_UNDO_TOAST_MS, cashOutShortLabel, cashOutWritesExpense, supplierNameHint, type CashOutDocType, type CashOutKind } from "@/lib/cash-outs";
import { ASILPOS_CASH_OUT_TEXT } from "@/lib/asilpos/cash-moves";
import type { PhotoUploadResponse } from "@/lib/photo-read/reading";
import type { ReceiptCheck, ReceiptField, ReceiptReading } from "@/lib/photo-read/receipt";
import { KESIRSIZ_TUTAR, kesirAsar } from "@/lib/para";
import { photoCaption } from "@/lib/photo-rules";
import { longDateTR } from "@/lib/reminders";
import { requestCashOutChange } from "@/server/actions/cash-out-requests";
import { deleteCashOut, restoreCashOut, saveCashOut } from "@/server/actions/cash-outs";
import type { CashOutCategory, CashOutView } from "@/server/data/cash-outs";

import { newClientKey } from "./cash-requests";
import { CheckNotices } from "./check-notices";
import { useKasaParasi } from "./kasa-parasi";
import { kurus } from "@/lib/money";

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

const amountText = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(kurus(v)).replace(".", ","));

function draftOf(line: CashOutView | null, kind: CashOutKind): Draft {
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
function applyReceipt(d: Draft, r: ReceiptReading, admin: boolean): { draft: Draft; filled: Partial<Record<DraftField, string>> } {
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

const REQUEST_INFO: Record<CashOutRequestMode["reason"], string> = {
  locked: CASH_OUT_REQUEST_TEXT.lockedDay,
  admin: CASH_OUT_REQUEST_TEXT.adminLine,
  old: "Eski bir güne ekleme yönetici onayıyla; onaylanınca o günün kasasına işlenir.",
};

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
  const para = useKasaParasi();
  const { money } = para;
  const line = mode.mode === "edit" ? mode.line : null;
  // AsilPOS'un kasa hareketinden gelen satır (Faz 3): tutar, tür ve gün AsilPOS'tan (sunucu da reddeder), silinmez
  const fromAsilpos = line?.asilposId != null;
  const [draft, setDraft] = useState<Draft>(() => draftOf(line, "harcama"));
  const [filled, setFilled] = useState<Partial<Record<DraftField, string>>>({});
  const [applied, setApplied] = useState<number | null>(null);
  const [reading, setReading] = useState<ReceiptReading | null>(null);
  const [viewer, setViewer] = useState<{ id: number; caption: string } | null>(null);
  const [pending, start] = useActionTransition();
  // İstek kipi: yöneticiye not ve çift dokunuşa karşı istemci anahtarı (pencere başına)
  const [note, setNote] = useState("");
  const [clientKey] = useState(newClientKey);

  // Okuma gelince (yükleme pencere açıkken biter) taslağa bir kez uygulanır; o arada yazılanlar kalır
  const fresh = uploaded && uploaded.reading?.kind === "fis" ? uploaded.reading : null;
  const freshKey = uploaded ? uploaded.photo.id * 10 + (fresh ? 1 : 0) : null;
  if (freshKey !== null && freshKey !== applied) {
    setApplied(freshKey);
    if (fresh) {
      setReading(fresh.ok ? fresh : null);
      if (fresh.ok) {
        const r = applyReceipt(draft, fresh, admin);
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
      ? [...categories, { id: line.categoryId, name: line.categoryName ?? "Yöneticinin seçtiği kategori", section: "" }]
      : categories;

  const set = (k: DraftField) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const chip = (k: DraftField, label: string) =>
    filled[k] !== undefined && draft[k] === filled[k] ? (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        {label}
        <Badge tone="blue">Fişten</Badge>
      </span>
    ) : (
      label
    );
  const warn = (k: ReceiptField) => (warnFields.has(k) ? true : undefined);

  function save() {
    const amount = parseNumberTR(draft.amount);
    if (amount === null || amount <= 0) return void (toast.error("Tutarı yazın (ör. 412,50)"), document.getElementById("co-amount")?.focus());
    if (kesirAsar(amount, para)) return void (toast.error(KESIRSIZ_TUTAR), document.getElementById("co-amount")?.focus());
    const vat = draft.vat.trim() ? parseNumberTR(draft.vat) : null;
    if (draft.vat.trim() && (vat === null || vat < 0)) return void (toast.error("KDV'yi tutar olarak yazın (ör. 15,31)"), document.getElementById("co-vat")?.focus());
    if (writes && !draft.categoryId) return void (toast.error("Kategori seçin"), document.getElementById("co-cat")?.focus());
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
      const label = cashOutShortLabel({ kind: draft.kind, amount, store: draft.store.trim() || null, description: draft.description.trim() || null });
      toast.success(`${line ? "Düzeltildi" : "Eklendi"}: ${label} · ${money(amount)}${res.data.expenseId ? " · Aylık harcamalar'a yazıldı" : ""}`);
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
      const label = cashOutShortLabel({ kind: draft.kind, amount, store: draft.store.trim() || null, description: draft.description.trim() || null });
      toast.success(`Onaya gönderildi: ${label} · ${money(amount)}`, { description: "Yönetici onaylayınca kasaya işlenir; sonucu zilde görürsünüz." });
      onClose();
    });
  }

  /** İstek kipi: satırın silinmesini ister */
  function askDelete() {
    if (!line) return;
    start(async () => {
      const res = await requestCashOutChange({ op: "sil", date: null, cashOutId: line.id, line: null, message: note, clientKey });
      if (!res.ok) return void toast.error(res.error, { duration: 10_000 });
      toast.success(`Silme isteği gönderildi: ${cashOutShortLabel(line)} · ${money(line.amount)}`, { description: "Yönetici silene kadar satır yerinde kalır." });
      onClose();
    });
  }

  function remove() {
    if (!line) return;
    start(async () => {
      const res = await deleteCashOut(line.id);
      if (!res.ok) return void toast.error(res.error);
      onClose();
      toast.success(`Silindi: ${cashOutShortLabel(line)} · ${money(line.amount)}`, {
        duration: CASH_OUT_UNDO_TOAST_MS,
        action: {
          label: "Geri al",
          onClick: () =>
            void tryAction(() => restoreCashOut(res.data.undo)).then((r) => {
              if (!r) return;
              if (!r.ok) toast.error(r.error);
              else toast.success(`Geri alındı: ${cashOutShortLabel(line)} · ${money(line.amount)}`);
            }),
        },
      });
    });
  }

  const busyPhoto = phase.kind === "scanning" || phase.kind === "compressing" || phase.kind === "uploading" || phase.kind === "reading";
  const caption = photoId ? photoCaption("fis", line?.createdAt ?? new Date().toISOString(), line?.createdByName ?? me) : "";

  return (
    <Dialog
      open={open}
      onClose={() => !pending && onClose()}
      title={request ? (line ? "Düzeltme iste" : "Ekleme iste") : line ? "Kasadan çıkanı düzelt" : "Kasadan çıkan"}
      description={request && !line && request.reason === "old" ? longDateTR(date) : undefined}
      footerStartOnPhone={request ? "body" : "footer"}
      footerStart={
        request && line && !fromAsilpos ? (
          <Button variant="ghost" className="text-bad" onClick={askDelete} disabled={pending}>
            <Trash2 size={15} /> Silinmesini iste
          </Button>
        ) : line && !locked && !fromAsilpos ? (
          <Button variant="ghost" className="text-bad" onClick={remove} disabled={pending}>
            <Trash2 size={15} /> Sil
          </Button>
        ) : undefined
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Vazgeç
          </Button>
          <Button onClick={save} disabled={pending || busyPhoto}>
            {pending ? (request ? "Gönderiliyor…" : "Kaydediliyor…") : busyPhoto ? "Fotoğraf bekleniyor…" : request ? "Onaya gönder" : "Kaydet"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {request ? (
          <Notice
            tone="neutral"
            size="sm"
            title={`${REQUEST_INFO[request.reason]}${request.pendingOp ? ` ${request.pendingOp === "sil" ? "Silme" : "Düzeltme"} isteğiniz bekliyor; yeniden gönderirseniz güncellenir.` : ""}`}
          />
        ) : null}
        {withPhoto ? (
          <div className="space-y-2">
            {photoId && !hidePhoto ? <PhotoThumb id={photoId} caption={caption} onOpen={() => setViewer({ id: photoId, caption })} /> : null}
            <PhotoStatus phase={phase} />
            {uploaded?.readError ? <ReadError message={uploaded.readError} onRetry={uploaded.canRetry ? () => onRetry(uploaded.photo.id) : undefined} busy={busyPhoto} /> : null}
            {fresh && !fresh.ok && fresh.error ? <p className="text-[13px] leading-5 text-bad">{fresh.error}</p> : null}
            {/* İstekte fişli satırın türü salt okunur (fişli satır alışveriştir; fiş bu yoldan değişmez) */}
            {request && line ? <p className="text-[13px] text-ink-mute">Ne için: {draft.kind === "harcama" ? "Alışveriş" : "Teslim · ödeme"}</p> : null}
          </div>
        ) : locked && !request ? null : fromAsilpos ? (
          <p className="text-[13px] text-ink-mute">Ne için: {draft.kind === "harcama" ? "Alışveriş" : "Teslim · ödeme"} (AsilPOS)</p>
        ) : (
          <Field label="Ne için" hint="Tedarikçinin şoförüne verilen borç ödemesi Teslim · ödeme'dir; gidere yazılmaz.">
            <Segmented<CashOutKind>
              label="Ne için"
              stretch
              value={draft.kind}
              onChange={(v) => setDraft((d) => ({ ...d, kind: v }))}
              options={[
                { value: "harcama", label: "Alışveriş" },
                { value: "teslim", label: "Teslim · ödeme" },
              ]}
            />
          </Field>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={chip("amount", `Tutar (${para.simge})`)} htmlFor="co-amount">
            <NumberInput id="co-amount" value={draft.amount} onChange={set("amount")} placeholder="0" enterKeyHint="next" data-warn={warn("amount")} readOnly={fromAsilpos} disabled={fromAsilpos} />
          </Field>
          <Field label={chip("store", harcama ? "Yer" : "Kime")} htmlFor="co-store">
            <Input id="co-store" value={draft.store} onChange={set("store")} maxLength={60} placeholder={harcama ? "ör. Migros" : "ör. patrona, bankaya, tedarikçiye (Sütaş)"} autoComplete="off" data-warn={warn("store")} />
          </Field>
          {supplierHint ? (
            <Notice
              tone="neutral"
              size="sm"
              className="sm:col-span-2"
              title={`${supplierHint} tedarikçimiz`}
              text="Borç ödemesiyse “Teslim · ödeme” seçin; alışverişse böyle kalsın."
              action={
                <Button size="xs" variant="secondary" onClick={() => setDraft((d) => ({ ...d, kind: "teslim" }))}>
                  Teslim · ödeme&apos;ye çevir
                </Button>
              }
            />
          ) : null}
          <Field label={chip("description", harcama ? "Ne alındı" : "Açıklama")} htmlFor="co-desc" className="sm:col-span-2">
            <Input id="co-desc" value={draft.description} onChange={set("description")} maxLength={200} placeholder={harcama ? "ör. süt, buz" : "isteğe bağlı"} autoComplete="off" data-warn={warn("summary")} />
          </Field>
          {withPhoto && harcama ? (
            <>
              <Field label={chip("receiptDate", "Fiş tarihi")} htmlFor="co-date">
                <Input id="co-date" type="date" value={draft.receiptDate} onChange={set("receiptDate")} data-warn={warn("receiptDate")} />
              </Field>
              <Field label={chip("vat", `KDV (${para.simge})`)} htmlFor="co-vat" hint="Fişteki toplam KDV; muhasebe için">
                <NumberInput id="co-vat" value={draft.vat} onChange={set("vat")} placeholder="isteğe bağlı" data-warn={warn("vat")} />
              </Field>
            </>
          ) : null}
          {harcama && admin ? (
            <div className="sm:col-span-2">
              <Switch checked={draft.toExpenses} onChange={(v) => setDraft((d) => ({ ...d, toExpenses: v }))} label="Aylık harcamalar'a da yaz" showText onText="Aylık harcamalar'a da yaz" offText="Aylık harcamalar'a yazılmaz" />
            </div>
          ) : null}
          {writes ? (
            <Field label={chip("categoryId", "Kategori")} htmlFor="co-cat" hint={suggested ? `Önerilen: ${suggested.name}` : undefined} className="sm:col-span-2">
              <Select id="co-cat" value={draft.categoryId} onChange={set("categoryId")} disabled={categoryFixed} data-warn={warn("categoryId")}>
                <option value="">Kategori seçin</option>
                {options.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
        </div>
        {harcama && !admin && !writes && docInvoice ? (
          <Notice tone="neutral" size="sm" title="Fatura olduğu için Aylık harcamalar'a yazılmadı; yönetici Faturalar'da görür" />
        ) : null}
        {locked && !request ? (
          <Notice tone="neutral" size="sm" title="Bu satır yöneticinin harcama kaydına bağlı" text="Silmek için yöneticiye haber verin." />
        ) : null}
        {fromAsilpos ? <Notice tone="neutral" size="sm" title="AsilPOS'tan geldi" text={ASILPOS_CASH_OUT_TEXT.hint} /> : null}
        {request ? (
          <Field label="Yöneticiye not" htmlFor="co-note" hint="İsteğe bağlı; neden eklendiğini ya da değiştiğini yazın">
            <Textarea id="co-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={200} />
          </Field>
        ) : null}
        <CheckNotices checks={checks} max={5} />
      </div>
      <PhotoViewer photo={viewer} onClose={() => setViewer(null)} />
    </Dialog>
  );
}
