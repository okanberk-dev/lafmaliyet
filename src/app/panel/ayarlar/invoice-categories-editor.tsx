"use client";

import { ArrowDown, ArrowUp, FileText, Plus, Save, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { tryAction } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { CardContent } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input, Select } from "@/components/ui/form";
import { InfoTip } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { Switch } from "@/components/ui/switch";
import { num } from "@/lib/format";
import {
  CATEGORY_NAME_MAX,
  categoryNameIssue,
  foldCategoryName,
  INVOICE_CATEGORY_ROLE_LABEL,
  NEW_CATEGORY_ROLES,
  type InvoiceCategory,
  type InvoiceCategoryRole,
} from "@/lib/invoice-categories";
import { deleteInvoiceCategory, saveInvoiceCategories } from "@/server/actions/invoice-categories";

import { ROLE_TONE } from "../faturalar/category-options";
import { SectionCard } from "./section-card";
import { invoiceCategoriesSummary } from "./summaries";

export interface InvoiceCategoryItem extends InvoiceCategory {
  /** Kullanıldığı yerler: fatura ve Paraşüt kuralı sayısı, bağlı olduğu Aylık harcamalar kategorisi */
  invoices: number;
  rules: number;
  expenseName: string | null;
  /** Kodun anahtarıyla bildiği kategori: silinmez */
  builtIn: boolean;
  /** Yeni faturalar buraya yazılır: pasife alınmaz */
  alwaysActive: boolean;
}

/** Satır: kayıtlıysa `saved`, yeni eklendiyse boş; `id` yalnız ekranın anahtarı */
interface Row {
  id: string;
  saved: InvoiceCategoryItem | null;
  name: string;
  role: InvoiceCategoryRole;
  active: boolean;
}

const rowOf = (c: InvoiceCategoryItem): Row => ({ id: c.key, saved: c, name: c.name, role: c.role, active: c.active });

/** Sunucudan yeni liste gelince (kaydet, sil) yazılmakta olanı koruyarak eşitler: kaydedilen yeni satır anahtarını alır, silinen düşer */
function mergeRows(rows: Row[], items: InvoiceCategoryItem[]): Row[] {
  const byKey = new Map(items.map((c) => [c.key, c]));
  const taken = new Set(rows.flatMap((r) => (r.saved && byKey.has(r.saved.key) ? [r.saved.key] : [])));
  const out: Row[] = [];
  for (const r of rows) {
    const item = r.saved ? byKey.get(r.saved.key) : items.find((c) => !taken.has(c.key) && c.name === r.name.trim());
    if (item) {
      taken.add(item.key);
      out.push({ ...r, saved: item, name: r.saved ? r.name : item.name, role: item.role });
    } else if (!r.saved) out.push(r);
  }
  for (const c of items) if (!taken.has(c.key)) out.push(rowOf(c));
  return out;
}

const usedIn = (c: InvoiceCategoryItem) => c.invoices > 0 || c.rules > 0 || c.expenseName !== null;
/** "12 fatura · Aylık harcamalar: Reklam · 2 kural"; adı değiştirildiyse ilk adı da (kayıtlarda o durur) */
function usageText(c: InvoiceCategoryItem): string {
  const parts = [
    c.invoices ? `${num(c.invoices)} fatura` : null,
    c.expenseName ? `Aylık harcamalar: ${c.expenseName}` : null,
    c.rules ? `${num(c.rules)} Paraşüt kuralı` : null,
    c.name !== c.key ? `ilk adı ${c.key}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "kullanılmıyor";
}

/**
 * Fatura kategorilerinin düzenleyicisi: ad, sıra ve aktif/pasif tek Kaydet'le; rol yalnız yeni satırda seçilir. Ad
 * değişince faturalara dokunulmaz, eski faturalar yeni adla aynı satırda sayılır.
 */
export function InvoiceCategoriesEditor({ categories }: { categories: InvoiceCategoryItem[] }) {
  const [rows, setRows] = useState<Row[]>(() => categories.map(rowOf));
  const [synced, setSynced] = useState(categories);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState<Row | null>(null);
  const [deleting, setDeleting] = useState(false);

  if (synced !== categories) {
    setSynced(categories);
    setRows((r) => mergeRows(r, categories));
  }

  const changed = (r: Row) => !r.saved || r.saved.name !== r.name || r.saved.active !== r.active;
  const dirty = rows.length !== categories.length || rows.some((r, i) => changed(r) || r.saved!.key !== categories[i].key);

  const patch = (id: string, p: Partial<Row>) => setRows((x) => x.map((r) => (r.id === id ? { ...r, ...p } : r)));
  const move = (i: number, d: -1 | 1) =>
    setRows((r) => {
      const j = i + d;
      if (j < 0 || j >= r.length) return r;
      const c = [...r];
      [c[i], c[j]] = [c[j], c[i]];
      return c;
    });
  const focusRow = (id: string) => requestAnimationFrame(() => document.getElementById(`fatura-kat-${id}`)?.focus());

  function add() {
    const id = `yeni-${Date.now()}`;
    setRows((r) => [...r, { id, saved: null, name: "", role: "gider", active: true }]);
    focusRow(id);
  }

  async function save() {
    const seen = new Set<string>();
    for (const r of rows) {
      const f = foldCategoryName(r.name);
      const issue = categoryNameIssue(r.name) ?? (seen.has(f) ? `“${r.name.trim()}” iki kez yazılmış; her kategorinin adı farklı olmalı` : null);
      if (issue) {
        focusRow(r.id);
        return void toast.error(issue);
      }
      seen.add(f);
    }
    setBusy(true);
    const res = await tryAction(() => saveInvoiceCategories(rows.map((r) => ({ key: r.saved?.key ?? null, name: r.name, role: r.saved ? null : r.role, active: r.active }))));
    setBusy(false);
    if (!res) return;
    if (res.ok) toast.success("Fatura kategorileri kaydedildi", { description: "Faturalarınız değişmedi; seçim listeleri ve raporlar yeni adları ve sırayı kullanır." });
    else toast.error(res.error);
  }

  async function remove(r: Row) {
    if (r.saved) {
      setDeleting(true);
      const key = r.saved.key;
      const res = await tryAction(() => deleteInvoiceCategory(key));
      setDeleting(false);
      if (!res) return;
      if (!res.ok) return void toast.error(res.error);
      toast.success(`“${r.saved.name}” silindi`);
    }
    setConfirmDel(null);
    setRows((x) => x.filter((y) => y.id !== r.id));
  }

  const deleteBlock = (r: Row): string | null =>
    !r.saved ? null : r.saved.builtIn ? "Yerleşik kategori, silinemez; kullanmıyorsanız pasif yapın" : usedIn(r.saved) ? "Kullanılan kategori silinemez; pasif yapın" : null;

  return (
    <SectionCard
      id="fatura-kategorileri"
      icon={<FileText />}
      title="Fatura kategorileri"
      description={
        <>
          Faturalar, Paraşüt kuralları ve raporlar bu listeyi bu sırayla kullanır. Adı değiştirince eski faturalar aynı satırda, yeni adla kalır.{" "}
          <InfoTip text="Mal alışı mal maliyetine girer. Gider, Aylık harcamalar'da bir kategoriye bağlıysa orada sayılır. Kafe dışı ve ortak hesabı kafenin hiçbir toplamına girmez. Kategorinin yeri eklerken seçilir, sonradan değişmez: geçmiş ayların rakamları oynamasın." />
        </>
      }
      summary={invoiceCategoriesSummary(categories)}
      dirty={dirty}
      meta={<span className="tabular">{rows.length} kategori</span>}
      actionsClassName="max-sm:w-full max-sm:[&>*]:flex-1"
      actions={
        <>
          <Button variant="secondary" onClick={add}>
            <Plus size={16} /> Ekle
          </Button>
          <Button variant={dirty ? "primary" : "secondary"} disabled={busy || !dirty} onClick={save}>
            <Save size={16} /> {busy ? "Kaydediliyor…" : "Kaydet"}
          </Button>
        </>
      }
    >
      <CardContent>
        <ol className="divide-y divide-line rounded-2xl bg-surface ring-1 ring-line">
          {rows.map((r, i) => {
            const label = r.name.trim() || "Yeni kategori";
            const block = deleteBlock(r);
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-2 py-2 sm:px-3">
                <span className="w-5 shrink-0 text-right text-xs text-ink-quiet tabular">{i + 1}</span>
                <Input
                  id={`fatura-kat-${r.id}`}
                  aria-label={`${i + 1}. fatura kategorisinin adı`}
                  value={r.name}
                  placeholder="Kategori adı"
                  maxLength={CATEGORY_NAME_MAX}
                  enterKeyHint="done"
                  data-warn={!r.saved || r.saved.name !== r.name || undefined}
                  onChange={(e) => patch(r.id, { name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      if (dirty && !busy) void save();
                    } else if (e.key === "Escape" && r.saved && r.saved.name !== r.name) {
                      // Esc yazılanı geri alır (kayıtlı ada döner)
                      e.preventDefault();
                      patch(r.id, { name: r.saved.name });
                    }
                  }}
                  className="min-w-0 flex-1 basis-[calc(100%-1.75rem)] sm:basis-40"
                />
                {r.saved ? (
                  <span className="ml-7 flex min-w-0 flex-1 basis-[calc(100%-1.75rem)] flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-mute tabular sm:ml-0 sm:basis-40">
                    <Badge tone={ROLE_TONE[r.role]}>{INVOICE_CATEGORY_ROLE_LABEL[r.role]}</Badge>
                    <span className="min-w-0">{usageText(r.saved)}</span>
                  </span>
                ) : (
                  <Select
                    aria-label={`${label}: gelir-giderdeki yeri`}
                    value={r.role}
                    onChange={(e) => patch(r.id, { role: e.target.value as InvoiceCategoryRole })}
                    className="ml-7 min-w-0 flex-1 basis-[calc(100%-1.75rem)] sm:ml-0 sm:basis-40"
                  >
                    {NEW_CATEGORY_ROLES.map((role) => (
                      <option key={role} value={role}>
                        {INVOICE_CATEGORY_ROLE_LABEL[role]}
                      </option>
                    ))}
                  </Select>
                )}
                <div className="ml-auto flex items-center gap-1.5 sm:ml-0">
                  <span title={r.saved?.alwaysActive ? "Yeni faturalar buraya yazılır; pasif yapılamaz" : undefined}>
                    <Switch checked={r.active} onChange={(active) => patch(r.id, { active })} label={`${label} aktif`} disabled={r.saved?.alwaysActive} showText className="w-20" />
                  </span>
                  <IconButton label={`${label}: yukarı taşı`} disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp size={15} />
                  </IconButton>
                  <IconButton label={`${label}: aşağı taşı`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown size={15} />
                  </IconButton>
                  <span title={block ?? undefined}>
                    <IconButton label={block ?? `${label}: sil`} tone="danger" disabled={block !== null} onClick={() => (r.saved ? setConfirmDel(r) : void remove(r))}>
                      <Trash2 size={15} />
                    </IconButton>
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
        {dirty ? (
          <Notice
            tone="warn"
            size="line"
            risk="veri"
            live="polite"
            className="mt-3"
            title="Değişiklikler kaydedilmedi"
            text="Kaydet'e ya da bir adın içindeyken Enter'a basın."
          />
        ) : null}
      </CardContent>
      <ConfirmDialog
        open={confirmDel !== null}
        onClose={() => setConfirmDel(null)}
        onConfirm={() => confirmDel && remove(confirmDel)}
        pending={deleting}
        title={confirmDel?.saved ? `“${confirmDel.saved.name}” kategorisi silinsin mi?` : ""}
        description="Kategori listeden silinir. Hiçbir faturada kullanılmadığı için raporlar etkilenmez; aynı adla yeniden ekleyebilirsiniz."
        confirmLabel="Kategoriyi sil"
      />
    </SectionCard>
  );
}
