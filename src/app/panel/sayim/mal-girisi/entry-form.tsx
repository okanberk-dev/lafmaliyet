"use client";

import { Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, NumberInput, Select, Textarea } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { parseNumberTR } from "@/lib/calc/expr";
import { ADJUST_REASONS, SAME_DAY_INVOICE_TEXT, SAME_DAY_INVOICE_TITLE, sameDayInvoiceLine, STOCK_ENTRY_LABEL, STOCK_ENTRY_MAX_LINES, type StockEntryKind } from "@/lib/stok-defteri/mal-girisi";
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

let seq = 0;
const blank = (): Line => ({ key: ++seq, ingredientId: "", qty: "", unit: "", amount: "" });

/**
 * Mal girişi ve düzeltme formu (ST1-4; docs/STOK-DEFTERI.md › Mal girişi): telefona uygun, satır satır malzeme, miktar ve
 * birim (sayım birimi önerilir), yöneticiye isteğe bağlı tutar (KDV hariç). Personel yalnız bugüne mal girişi yazar.
 * Düzeltme yalnız yöneticide: eksi ya da artı miktar ve neden. ST1-4c (yalnız yönetici): mal girişi elle girilmiş kalemsiz
 * faturaya bağlanır (`invoices`; Bekleyen girişler'den `presetInvoice` seçili gelir) ve bu şubeden başka şubeye transfer
 * yazılır (`transferTargets`; tutar yok, mal çıkan şubenin maliyetiyle geçer). ST1-4c (6): seçili gün ve satırın malzemesi
 * için deftere girmiş fatura kalemi varsa (`invoiceLines`, "gün|malzeme") mal girişinde satırın altında uyarı; kayıt engellenmez
 */
export function StockEntryForm({
  branchId,
  branchName,
  today,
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
      toast.success(r.data.repeated ? "Bu kayıt zaten yazılmıştı" : `${STOCK_ENTRY_LABEL[kind]} kaydedildi · ${r.data.count} kalem`);
      setInvoiceId("");
      setLines([blank()]);
      setSupplier("");
      setNote("");
      setClientKey(crypto.randomUUID());
    });
  };

  return (
    <div className="space-y-4">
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
                <Field label="Miktar" htmlFor={`giris-miktar-${l.key}`}>
                  <NumberInput id={`giris-miktar-${l.key}`} value={l.qty} onChange={(e) => update(l.key, { qty: e.target.value })} className="text-base sm:text-sm" placeholder="Ör. 2" />
                </Field>
                <Field label="Birim" htmlFor={`giris-birim-${l.key}`}>
                  <Select id={`giris-birim-${l.key}`} value={l.unit || ing?.units[0]?.unit || ""} disabled={!ing} onChange={(e) => update(l.key, { unit: e.target.value })}>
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
                <Field label="Tutar, KDV hariç (isteğe bağlı)" htmlFor={`giris-tutar-${l.key}`} hint="Boşsa son alış fiyatıyla tahmini" className="mt-2">
                  <NumberInput id={`giris-tutar-${l.key}`} value={l.amount} onChange={(e) => update(l.key, { amount: e.target.value })} className="text-base sm:text-sm" />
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
