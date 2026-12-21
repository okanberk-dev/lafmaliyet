"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, NumberInput, Select, Textarea } from "@/components/ui/form";
import { BRANCH_LEAVE, useLeaveGuard } from "@/components/ui/leave-guard";
import { Notice } from "@/components/ui/notice";
import { parseNumberTR } from "@/lib/calc/expr";
import { ADJUST_REASONS, SAME_DAY_INVOICE_TEXT, SAME_DAY_INVOICE_TITLE, sameDayInvoiceLine, STOCK_ENTRY_LABEL, STOCK_ENTRY_MAX_LINES, type StockEntryKind } from "@/lib/stok-defteri/mal-girisi";
import {
  droppedEntryLinesText,
  ENTRY_DRAFT_NO_AMOUNTS,
  entryDraftJson,
  entryDraftKey,
  entryDraftOf,
  entryDraftTitle,
  entryLeaveText,
  parseEntryDraft,
  REPEATED_ENTRY_TEXT,
  restoreEntryDraft,
  staleEntryDraftKeys,
  type EntryDraft,
} from "@/lib/stok-defteri/mal-girisi-taslak";
import { addStockEntries, addStockTransfer, voidStockEntry } from "@/server/actions/stok-girisi";

import { groupIngredients, IngredientCombobox } from "../../parasut/ingredient-combobox";

/** Formun malzemesi: sayım birimi önce, sonra malzemenin kendi birimi */
export interface EntryIngredient {
  id: number;
  name: string;
  unit: string;
  category: string;
  units: { unit: string; factor: number }[];
}

interface Line {
  key: number;
  ingredientId: string;
  qty: string;
  unit: string;
  amount: string;
}

/** Satırın anahtarı (React key ve iç durum); HTML kimliği satır sırasından gelir: sayaç sunucuda her istekte artar */
let seq = 0;
const blank = (): Line => ({ key: ++seq, ingredientId: "", qty: "", unit: "", amount: "" });

/** Taslağın okunuşu (useSyncExternalStore: sunucuda ve hidrasyonda null, sonra bu cihazdaki taslak) */
const noopSubscribe = () => () => {};
function readDraft(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Taslağın son yazılış saati, cihazın saatiyle (cihaz şubede; taslak bugünün iş günü) */
function draftClock(at: string): string | null {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? null : new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" }).format(d);
}

/**
 * Mal girişi ve düzeltme formu (ST1-4; docs/STOK-DEFTERI.md › Mal girişi): telefona uygun, satır satır malzeme, miktar ve
 * birim (sayım birimi önerilir), yöneticiye isteğe bağlı tutar (KDV hariç). Personel yalnız bugüne mal girişi yazar.
 * Düzeltme yalnız yöneticide: eksi ya da artı miktar ve neden. ST1-4c (yalnız yönetici): mal girişi elle girilmiş kalemsiz
 * faturaya bağlanır (`invoices`; Bekleyen girişler'den `presetInvoice` seçili gelir) ve bu şubeden başka şubeye transfer
 * yazılır (`transferTargets`; tutar yok, mal çıkan şubenin maliyetiyle geçer). ST1-4c (6): seçili gün ve satırın malzemesi
 * için deftere girmiş fatura kalemi varsa (`invoiceLines`, "gün|malzeme") mal girişinde satırın altında uyarı; kayıt engellenmez.
 * Yarım kalan mal girişi bu cihazda taslak olarak durur (kişi `userId` + şube + iş günü `today`; tutarsız) ve dolu formdan
 * çıkış önce sorar (docs/STOK-DEFTERI.md › Mal girişi › Yarım kalan mal girişi)
 */
export function StockEntryForm({
  branchId,
  branchName,
  today,
  userId,
  admin,
  ingredients,
  invoices = [],
  presetInvoice = null,
  transferTargets = [],
  invoiceLines = [],
}: {
  branchId: string;
  branchName: string;
  today: string;
  /** Formu dolduran (taslağın sahibi: ortak telefonda başkasına önerilmez) */
  userId: number;
  admin: boolean;
  ingredients: EntryIngredient[];
  invoices?: { id: number; label: string }[];
  presetInvoice?: number | null;
  transferTargets?: { id: string; name: string }[];
  invoiceLines?: string[];
}) {
  const [kind, setKind] = useState<StockEntryKind>("giris");
  const [invoiceId, setInvoiceId] = useState<string>(presetInvoice ? String(presetInvoice) : "");
  const [toBranch, setToBranch] = useState<string>(transferTargets[0]?.id ?? "");
  const [date, setDate] = useState(today);
  const [lines, setLines] = useState<Line[]>(() => [blank()]);
  const [supplier, setSupplier] = useState("");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState<string>(ADJUST_REASONS[0]);
  // Düzeltmenin yönü: iPhone'un sayı klavyesinde eksi tuşu yok, miktar hep artı yazılır
  const [dir, setDir] = useState<"dus" | "ekle">("dus");
  const [error, setError] = useState<string | null>(null);
  const [clientKey, setClientKey] = useState(() => crypto.randomUUID());
  const [pending, run] = useActionTransition();
  const groups = useMemo(() => groupIngredients(ingredients), [ingredients]);
  const byId = useMemo(() => new Map(ingredients.map((i) => [String(i.id), i])), [ingredients]);
  const invoiceKeys = useMemo(() => new Set(invoiceLines), [invoiceLines]);
  const unitLabel = (u: string) => u;

  const update = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  // ---------------------------------------------------------------- Taslak ve ayrılma uyarısı
  // Yarım kalan mal girişi bu cihazda taslak olarak durur (src/lib/stok-defteri/mal-girisi-taslak.ts): telefon kilitlense,
  // başka uygulamaya geçilse ya da sayfa yenilense de satırlar kaybolmaz; form yeniden açılınca "Geri yükle" önerilir.
  // Taslak kişi + şube + iş günü başına (ortak telefonda başkasına, öbür şubeye, ertesi güne önerilmez); yalnız mal girişi,
  // tutarsız (alış tutarı cihazda kalmaz); gönderim anahtarıyla (yanıtı gelmeyen kayıt ikinci kez yazılmaz). Başarılı
  // kayıtta, "Sil"de ve iş günü değişince silinir. Dolu formdan çıkmak önce sorar (useLeaveGuard)
  const draftKey = entryDraftKey({ userId, branch: branchId, day: today });
  const dirty = supplier.trim() !== "" || note.trim() !== "" || lines.some((l) => l.ingredientId !== "" || l.qty.trim() !== "" || l.amount.trim() !== "");
  const body = entryDraftOf({ kind, userId, branch: branchId, day: today, date, lines, supplier, note, invoiceId, clientKey });
  const draftBody = body ? JSON.stringify(body) : "";
  const wroteDraft = useRef(false);
  useEffect(() => {
    try {
      if (draftBody) {
        window.localStorage.setItem(draftKey, entryDraftJson({ ...(JSON.parse(draftBody) as Omit<EntryDraft, "at">), at: new Date().toISOString() }));
        wroteDraft.current = true;
      } else if (wroteDraft.current) {
        window.localStorage.removeItem(draftKey);
        wroteDraft.current = false;
      }
    } catch {
      // Gizli pencere ya da dolu depolama: taslaksız devam
    }
  }, [draftBody, draftKey]);
  // Bugünden eski iş günlerinin taslakları (artık önerilmez) bir kez temizlenir
  useEffect(() => {
    try {
      const keys = Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i) ?? "");
      for (const k of staleEntryDraftKeys(keys, today)) window.localStorage.removeItem(k);
    } catch {
      // yok sayılır
    }
  }, [today]);
  // Bant yalnız açılışta var olan taslak için; bu açılışta yazmaya başlanınca o taslağın üstüne yazılır, bant geri gelmez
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
  if (draftBody && !draftGone) setDraftGone(true);
  const draft = !dirty && !draftGone ? parseEntryDraft(storedDraft, { userId, branch: branchId, day: today }) : null;
  const back = draft ? restoreEntryDraft(draft, { ingredients: byId, invoices: invoices.map((i) => i.id), admin, today }) : null;
  function forgetDraft() {
    try {
      window.localStorage.removeItem(draftKey);
    } catch {
      // yok sayılır
    }
    wroteDraft.current = false;
    setDraftGone(true);
  }
  /** Taslağı forma geri yükler: satırlar (malzemesi listede olmayan düşer), tedarikçi, not, fatura, gün, gönderim anahtarı */
  function restoreDraft() {
    if (!back) return;
    setKind("giris");
    setLines(back.lines.length ? back.lines.map((l) => ({ ...blank(), ...l })) : [blank()]);
    setSupplier(back.supplier);
    setNote(back.note);
    if (back.invoiceId !== null) setInvoiceId(String(back.invoiceId));
    if (back.date) setDate(back.date);
    if (back.clientKey) setClientKey(back.clientKey);
    setError(null);
    toast.success("Mal girişi geri yüklendi", {
      description: [back.dropped ? droppedEntryLinesText(back.dropped) : null, admin ? ENTRY_DRAFT_NO_AMOUNTS : null, "Kontrol edip kaydedin."].filter(Boolean).join(" "),
    });
  }
  const router = useRouter();
  const [leaveHref, setLeaveHref] = useLeaveGuard(dirty, BRANCH_LEAVE);

  const submit = () => {
    setError(null);
    const parsed: { ingredientId: number; qty: number; unit: string; factor: number; amount: number | null }[] = [];
    for (const l of lines) {
      if (!l.ingredientId && !l.qty) continue;
      const ing = byId.get(l.ingredientId);
      const qty = parseNumberTR(l.qty);
      if (!ing) return setError("Her satırda malzeme seçin");
      if (qty === null || !(qty > 0)) return setError(`${ing.name}: miktarı sıfırdan büyük yazın`);
      const u = ing.units.find((x) => x.unit === (l.unit || ing.units[0].unit)) ?? ing.units[0];
      const amount = admin && kind === "giris" && l.amount.trim() ? parseNumberTR(l.amount) : null;
      // Transferde tutar yok: mal çıkan şubenin maliyetiyle geçer
      if (admin && kind === "giris" && l.amount.trim() && (amount === null || amount < 0)) return setError(`${ing.name}: tutar geçersiz`);
      parsed.push({ ingredientId: ing.id, qty: kind === "duzeltme" && dir === "dus" ? -qty : qty, unit: u.unit, factor: u.factor, amount });
    }
    if (!parsed.length) return setError("En az bir satır girin");
    const why = kind === "duzeltme" ? [reason === "Başka" ? "" : reason, note.trim()].filter(Boolean).join(" · ") : note.trim();
    if (kind === "duzeltme" && !why) return setError("Düzeltmenin nedenini yazın");
    if (kind === "transfer" && !toBranch) return setError("Giren şubeyi seçin");
    run(async () => {
      const r =
        kind === "transfer"
          ? await addStockTransfer({ fromBranchId: branchId, toBranchId: toBranch, date, lines: parsed, note: why || null, clientKey })
          : await addStockEntries({ kind, date, lines: parsed, supplier: supplier.trim() || null, note: why || null, clientKey, branchId, invoiceId: kind === "giris" && invoiceId ? Number(invoiceId) : null });
      if (!r.ok) return void setError(r.error);
      forgetDraft();
      // Aynı gönderim anahtarı ikinci kez yazılmaz; anahtar ilk gönderimin satırlarını tutar. Yanıtı gelmeyen gönderimden ya da
      // geri yüklenen taslaktan sonra satır eklendiyse ya da değiştirildiyse o satırlar yazılmamıştır: kullanıcıya açıkça söylenir
      if (r.data.repeated) toast.warning("Bu kayıt zaten yazılmıştı", { description: REPEATED_ENTRY_TEXT, duration: 12_000 });
      else toast.success(`${STOCK_ENTRY_LABEL[kind]} kaydedildi · ${r.data.count} kalem`);
      setInvoiceId("");
      setLines([blank()]);
      setSupplier("");
      setNote("");
      setClientKey(crypto.randomUUID());
    });
  };

  const draftTime = draft?.at ? draftClock(draft.at) : null;
  const leave = entryLeaveText(leaveHref !== null && draftBody !== "" && readDraft(draftKey) !== null, admin && kind === "giris" && lines.some((l) => l.amount.trim() !== ""));

  return (
    <div className="space-y-4">
      {back ? (
        <Notice
          tone="neutral"
          live="polite"
          title={entryDraftTitle(back.lines.filter((l) => l.ingredientId !== "").length)}
          text={`${draftTime ? `Bu cihazda son yazılış ${draftTime}. ` : ""}Kaydedilmedi; sayfa kapanmış ya da bağlantı gitmiş olabilir.${back.dropped ? ` ${droppedEntryLinesText(back.dropped)}` : ""}`}
          action={
            <span className="flex flex-wrap gap-1.5">
              <Button size="xs" onClick={restoreDraft}>
                Geri yükle
              </Button>
              <Button size="xs" variant="ghost" onClick={forgetDraft}>
                Sil
              </Button>
            </span>
          }
        />
      ) : null}
      {admin ? (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Kayıt türü">
          {(transferTargets.length ? (["giris", "duzeltme", "transfer"] as const) : (["giris", "duzeltme"] as const)).map((k) => (
            <Button key={k} type="button" size="sm" variant={kind === k ? "primary" : "outline"} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {STOCK_ENTRY_LABEL[k]}
            </Button>
          ))}
        </div>
      ) : null}
      {kind === "duzeltme" ? (
        <>
          <Notice tone="neutral" size="sm" title="Düzeltme sayım değildir" text="Düşülen miktar stoktan en eski partiden çıkar, eklenen miktar son alış fiyatıyla girer. Nedeni zorunlu." />
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Düzeltmenin yönü">
            {(
              [
                ["dus", "Stoktan düş"],
                ["ekle", "Stoğa ekle"],
              ] as const
            ).map(([k, label]) => (
              <Button key={k} type="button" size="sm" variant={dir === k ? "primary" : "outline"} aria-pressed={dir === k} onClick={() => setDir(k)}>
                {label}
              </Button>
            ))}
          </div>
        </>
      ) : null}
      {kind === "transfer" ? (
        <Notice tone="neutral" size="sm" title={`${branchName}'dan başka şubeye`} text="Mal bu şubenin en eski partisinden düşer, giren şubeye aynı maliyetle girer. İptal iki şubede birden geri alır." />
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Gün" htmlFor="giris-gun" hint={admin ? `${branchName} · geçmiş gün seçilebilir` : `${branchName} · bugün`}>
          <Input id="giris-gun" type="date" value={date} max={today} disabled={!admin} onChange={(e) => setDate(e.target.value)} className="text-base sm:text-sm" />
        </Field>
        {kind === "transfer" ? (
          <Field label="Giren şube" htmlFor="giris-giren-sube">
            <Select id="giris-giren-sube" value={toBranch} onChange={(e) => setToBranch(e.target.value)}>
              {transferTargets.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : kind === "giris" ? (
          <Field label="Tedarikçi (isteğe bağlı)" htmlFor="giris-tedarikci">
            <Input id="giris-tedarikci" value={supplier} maxLength={120} onChange={(e) => setSupplier(e.target.value)} className="text-base sm:text-sm" />
          </Field>
        ) : (
          <Field label="Neden" htmlFor="giris-neden">
            <Select id="giris-neden" value={reason} onChange={(e) => setReason(e.target.value)}>
              {ADJUST_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>

      {admin && kind === "giris" && invoices.length ? (
        <Field label="Elle girilmiş faturaya bağla (isteğe bağlı)" htmlFor="giris-fatura" hint="Faturanın kalemleri sonradan Paraşüt'ten gelirse bu giriş kendiliğinden düşer: mal iki kez sayılmaz">
          <Select id="giris-fatura" value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)}>
            <option value="">Bağlama</option>
            {invoices.map((inv) => (
              <option key={inv.id} value={inv.id}>
                {inv.label}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      <ul className="space-y-3">
        {lines.map((l, i) => {
          const ing = byId.get(l.ingredientId);
          return (
            <li key={l.key} className="rounded-card border border-line p-3">
              <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
                <IngredientCombobox value={l.ingredientId} onChange={(id) => update(l.key, { ingredientId: id, unit: "" })} groups={groups} unitLabel={unitLabel} label={`${i + 1}. satırın malzemesi`} />
                <Field label="Miktar" htmlFor={`giris-miktar-${i}`}>
                  <NumberInput id={`giris-miktar-${i}`} value={l.qty} onChange={(e) => update(l.key, { qty: e.target.value })} className="text-base sm:text-sm" placeholder="Ör. 2" />
                </Field>
                <Field label="Birim" htmlFor={`giris-birim-${i}`}>
                  <Select id={`giris-birim-${i}`} value={l.unit || ing?.units[0]?.unit || ""} disabled={!ing} onChange={(e) => update(l.key, { unit: e.target.value })}>
                    {(ing?.units ?? []).map((u) => (
                      <option key={u.unit} value={u.unit}>
                        {u.unit}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Button type="button" variant="ghost" size="icon" aria-label={`${i + 1}. satırı sil`} disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                  <Trash2 size={16} aria-hidden="true" />
                </Button>
              </div>
              {sameDayInvoiceLine(invoiceKeys, kind, date, l.ingredientId) ? <Notice tone="warn" risk="veri" size="sm" className="mt-2" title={SAME_DAY_INVOICE_TITLE} text={SAME_DAY_INVOICE_TEXT} /> : null}
              {admin && kind === "giris" ? (
                <Field label="Tutar, KDV hariç (isteğe bağlı)" htmlFor={`giris-tutar-${i}`} hint="Boşsa son alış fiyatıyla tahmini" className="mt-2">
                  <NumberInput id={`giris-tutar-${i}`} value={l.amount} onChange={(e) => update(l.key, { amount: e.target.value })} className="text-base sm:text-sm" />
                </Field>
              ) : null}
            </li>
          );
        })}
      </ul>
      <Button type="button" variant="outline" size="sm" disabled={lines.length >= STOCK_ENTRY_MAX_LINES} onClick={() => setLines((ls) => [...ls, blank()])}>
        <Plus size={14} aria-hidden="true" />
        Satır ekle
      </Button>
      <Field label={kind === "duzeltme" ? "Açıklama" : "Not (isteğe bağlı)"} htmlFor="giris-not">
        <Textarea id="giris-not" value={note} maxLength={300} rows={2} onChange={(e) => setNote(e.target.value)} className="text-base sm:text-sm" />
      </Field>
      {error ? <Notice tone="bad" size="sm" title={error} /> : null}
      <div className="flex justify-end">
        <Button type="button" disabled={pending} onClick={submit} className="max-sm:w-full">
          Kaydet
        </Button>
      </div>
      {/* Kaydedilmemiş formdan çıkış (menü, sekmeler, şube seçici): önce sorulur. Mal girişinin taslağı bu cihazda kalır;
          düzeltme ve transfer taslak tutmaz, kaybolur */}
      {leaveHref !== null ? (
        <ConfirmDialog
          open
          onClose={() => setLeaveHref(null)}
          onConfirm={() => {
            const href = leaveHref;
            setLeaveHref(null);
            router.push(href);
          }}
          title={`Kaydedilmemiş ${STOCK_ENTRY_LABEL[kind].toLocaleLowerCase("tr")} var`}
          {...leave}
        />
      ) : null}
    </div>
  );
}

/** Yöneticinin "İptal et" düğmesi ve nedeni (silme yok; satır kalır, deftere girmez) */
export function VoidEntryButton({ id, label }: { id: number; label: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useActionTransition();
  return (
    <>
      <Button type="button" variant="ghost" size="xs" onClick={() => setOpen(true)}>
        İptal et
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Kaydı iptal et"
        description={label}
        size="sm"
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Vazgeç
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={pending}
              onClick={() =>
                run(async () => {
                  const r = await voidStockEntry({ id, reason });
                  if (!r.ok) return void setError(r.error);
                  setOpen(false);
                  toast.success("Kayıt iptal edildi");
                })
              }
            >
              İptal et
            </Button>
          </>
        }
      >
        <Field label="Neden" htmlFor={`iptal-${id}`} error={error ?? undefined}>
          <Input id={`iptal-${id}`} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} className="text-base sm:text-sm" />
        </Field>
      </Dialog>
    </>
  );
}
