"use client";

import { ArrowDown, ArrowUp, Plus, Save, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { tryAction } from "@/components/ui/action-error";
import { Button, IconButton } from "@/components/ui/button";
import { CardContent } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { Switch } from "@/components/ui/switch";
import { foldListName, LIST_NAME_MAX, type NamedItem } from "@/lib/named-list";
import type { ActionResult } from "@/server/actions/util";

import { ayarListeleriMetin } from "./liste-metin";
import { nameChanged, rowsDirty, type ListFormOps, type ListRow } from "./list-rows";
import { SectionCard } from "./section-card";
import type { SettingsSectionId } from "./sections";

/**
 * Ayarlar'daki sıralı listelerin ortak düzenleyicisi (fatura kategorileri, hammadde kategorileri, sayım grupları): ad, sıra ve
 * aktif/pasif tek Kaydet'le yazılır; silme satırda, onayla. Ad değişince kayıtlara dokunulmaz.
 */
export function ListEditor<T extends NamedItem, R extends ListRow<T>, L extends NamedItem>({
  listed,
  form: ops,
  id,
  icon,
  title,
  description,
  summary,
  noun,
  inputId,
  nameLabel,
  namePlaceholder,
  nameIssue,
  repeated,
  newRow,
  cell,
  save: saveList,
  saved: savedText,
  remove: removeItem,
  deleteBlock: blockOf,
  alwaysActive,
  confirm,
  note,
}: {
  /** Sayfanın listesi (sunucudan) */
  listed: T[];
  form: ListFormOps<T, R, L>;
  id: SettingsSectionId;
  icon: ReactNode;
  title: string;
  description: ReactNode;
  summary: (items: readonly T[]) => string;
  /** Satırın türü, tekil ve çoğul: "8 kategori", "Yeni kategori" */
  noun: readonly [tek: string, cok: string];
  /** Ad alanının kimliği ("fatura-kat-…") */
  inputId: string;
  /** "3. <nameLabel>": "fatura kategorisinin adı" */
  nameLabel: string;
  namePlaceholder: string;
  nameIssue: (name: string) => string | null;
  /** İki kez yazılan adın iletisi */
  repeated: (name: string) => string;
  newRow: (id: string) => R;
  /** Addan sonraki hücre: kayıtlı satırda kullanıldığı yer, yeni satırda seçilecek şey */
  cell: (row: R, ctx: { label: string; busy: boolean; patch: (p: Partial<R>) => void }) => ReactNode;
  save: (sent: readonly R[], seen: { key: string; name: string; active: boolean }[]) => Promise<ActionResult<L[]>>;
  saved: { title: string; description: string };
  remove: (key: string) => Promise<ActionResult>;
  /** Silinemezse nedeni */
  deleteBlock: (item: T) => string | null;
  /** Pasif yapılamazsa nedeni */
  alwaysActive: (item: T) => string | null;
  confirm: { title: (name: string) => string; description: string; confirmLabel: string };
  /** Listenin altındaki açıklama */
  note?: ReactNode;
}) {
  const dil = useDil();
  const m = useMetin(ayarListeleriMetin);
  // `items` formun dayandığı liste: sayfayla gelir, kayıttan ve silmeden sonra sayfayı beklemeden yenilenir
  const [form, setForm] = useState(() => ops.formOf(listed));
  const [synced, setSynced] = useState(listed);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState<R | null>(null);
  const [deleting, setDeleting] = useState(false);

  if (synced !== listed) {
    setSynced(listed);
    setForm((f) => ops.syncForm(f, listed));
  }

  const { items, rows } = form;
  const setRows = (next: (rows: readonly R[]) => readonly R[]) => setForm((f) => ({ ...f, rows: next(f.rows) }));
  const dirty = rowsDirty(rows, items);

  const patch = (rowId: string, p: Partial<R>) => setRows((x) => x.map((r) => (r.id === rowId ? { ...r, ...p } : r)));
  const move = (i: number, d: -1 | 1) =>
    setRows((r) => {
      const j = i + d;
      if (j < 0 || j >= r.length) return r;
      const c = [...r];
      [c[i], c[j]] = [c[j], c[i]];
      return c;
    });
  const focusRow = (rowId: string) => requestAnimationFrame(() => document.getElementById(`${inputId}-${rowId}`)?.focus());

  function add() {
    const rowId = `yeni-${Date.now()}`;
    setRows((r) => [...r, newRow(rowId)]);
    focusRow(rowId);
  }

  async function save() {
    const seen = new Set<string>();
    for (const r of rows) {
      const f = foldListName(r.name);
      const issue = nameIssue(r.name) ?? (seen.has(f) ? repeated(r.name.trim()) : null);
      if (issue) {
        focusRow(r.id);
        return void toast.error(issue); // uyari-kodsuz: form
      }
      seen.add(f);
    }
    setBusy(true);
    // İkinci liste formun dayandığı hâl: bu arada başkası değiştirdiyse sunucu kaydı reddeder ve sayfayı yeniler
    const sent = rows;
    const res = await tryAction(() =>
      saveList(
        sent,
        items.map(({ key, name, active }) => ({ key, name, active })),
      ),
    );
    setBusy(false);
    if (!res) return;
    if (!res.ok) return void toast.error(res.error);
    setForm((f) => ops.savedForm(f, sent, res.data));
    toast.success(savedText.title, { description: savedText.description });
  }

  async function remove(r: R) {
    if (r.saved) {
      setDeleting(true);
      const key = r.saved.key;
      const res = await tryAction(() => removeItem(key));
      setDeleting(false);
      if (!res) return;
      if (!res.ok) return void toast.error(res.error);
      toast.success(m.silindi(r.saved.name));
      setForm((f) => ops.removedForm(f, key));
    } else setRows((x) => x.filter((y) => y.id !== r.id));
    setConfirmDel(null);
  }

  return (
    <SectionCard
      id={id}
      icon={icon}
      title={title}
      description={description}
      summary={summary(items)}
      dirty={dirty}
      meta={
        <span className="tabular">
          {rows.length}
          {` ${noun[rows.length === 1 ? 0 : 1]}`}
        </span>
      }
      actionsClassName="max-sm:w-full max-sm:[&>*]:flex-1"
      actions={
        <>
          <Button variant="secondary" onClick={add}>
            <Plus size={16} /> {m.ekle}
          </Button>
          <Button variant={dirty ? "primary" : "secondary"} disabled={busy || !dirty} onClick={save}>
            <Save size={16} /> {busy ? m.kaydediliyor : m.kaydet}
          </Button>
        </>
      }
    >
      <CardContent>
        <ol className="divide-y divide-line rounded-card bg-surface ring-1 ring-line">
          {rows.map((r, i) => {
            const label = r.name.trim() || m.yeni(noun[0]);
            const block = r.saved ? blockOf(r.saved) : null;
            const keepActive = r.saved ? alwaysActive(r.saved) : null;
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-2 py-2 sm:px-3">
                <span className="w-5 shrink-0 text-right text-xs text-ink-quiet tabular">{i + 1}</span>
                <Input
                  id={`${inputId}-${r.id}`}
                  aria-label={`${i + 1}. ${nameLabel}`}
                  value={r.name}
                  placeholder={namePlaceholder}
                  maxLength={LIST_NAME_MAX}
                  enterKeyHint="done"
                  data-warn={nameChanged(r) || undefined}
                  onChange={(e) => patch(r.id, { name: e.target.value } as Partial<R>)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      if (dirty && !busy) void save();
                    } else if (e.key === "Escape" && r.saved && r.saved.name !== r.name) {
                      // Esc yazılanı geri alır (kayıtlı ada döner)
                      e.preventDefault();
                      patch(r.id, { name: r.saved.name } as Partial<R>);
                    }
                  }}
                  className="min-w-0 flex-1 basis-[calc(100%-1.75rem)] sm:basis-40"
                />
                {cell(r, { label, busy, patch: (p) => patch(r.id, p) })}
                <div className="ml-auto flex items-center gap-1.5 sm:ml-0">
                  <span title={keepActive ?? undefined}>
                    <Switch
                      checked={r.active}
                      onChange={(active) => patch(r.id, { active } as Partial<R>)}
                      label={m.aktif(label)}
                      disabled={keepActive !== null}
                      showText
                      // Açık ve kapalıyken aynı genişlik: İngilizcesi ("Inactive") daha uzun
                      className={dil === "tr" ? "w-20" : "w-[6.25rem]"}
                    />
                  </span>
                  <IconButton label={m.yukari(label)} disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp size={15} />
                  </IconButton>
                  <IconButton label={m.asagi(label)} disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown size={15} />
                  </IconButton>
                  <span title={block ?? undefined}>
                    <IconButton label={block ?? m.sil(label)} tone="danger" disabled={block !== null || (busy && !r.saved)} onClick={() => (r.saved ? setConfirmDel(r) : void remove(r))}>
                      <Trash2 size={15} />
                    </IconButton>
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
        {note ? <p className="mt-2 text-xs text-pretty text-ink-mute">{note}</p> : null}
        {dirty ? (
          <Notice
            tone="warn"
            size="line"
            risk="veri"
            live="polite"
            className="mt-3"
            title={m.kaydedilmedi}
            text={m.kaydedilmediNot}
          />
        ) : null}
      </CardContent>
      <ConfirmDialog
        open={confirmDel !== null}
        onClose={() => setConfirmDel(null)}
        onConfirm={() => confirmDel && remove(confirmDel)}
        pending={deleting}
        title={confirmDel?.saved ? confirm.title(confirmDel.saved.name) : ""}
        description={confirm.description}
        confirmLabel={confirm.confirmLabel}
      />
    </SectionCard>
  );
}
