"use client";

import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Select } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { BACKFILL_KINDS, type BackfillItem, preselected } from "@/lib/branch-backfill";
import { dateTR } from "@/lib/format";
import { applyBranchBackfill, previewBranchBackfill, undoBranchBackfill } from "@/server/actions/branch-backfill";
import type { BackfillPreview } from "@/server/branch-backfill";

const keyOf = (i: Pick<BackfillItem, "kind" | "id">) => `${i.kind}:${i.id}`;

/** Atamadan sonra ekranda kalan özet: Geri al bu toplu kimlikle çalışır */
interface Done {
  batchId: string;
  shortId: string;
  targetName: string;
  applied: number;
  skipped: { title: string; reason: string }[];
}

/**
 * Açılış öncesi kayıtların istemci kısmı: hedef şube (ilk açılan şube, değiştirilebilir), kayıt kayıt aday listesi (her
 * satırda işaret kutusu; açılıştan önce olduğu kesin olanlar seçili gelir, belirsiz olanlar işaretsiz, nedeniyle), "Seç" onayı ve Geri al. Kapalı döneme düşen harcama işaret kutusuz, nedeniyle
 * listelenir ve atanmaz.
 */
export function BackfillPanel({ initial }: { initial: BackfillPreview }) {
  const [pending, start] = useActionTransition();
  const [preview, setPreview] = useState(initial);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(initial.ok ? initial.items.filter(preselected).map(keyOf) : []));
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState<Done | null>(null);

  const reload = (target: string | null) =>
    start(async () => {
      const r = await previewBranchBackfill(target);
      if (!r.ok) return void toast.error(r.error);
      setPreview(r.data);
      setPicked(new Set(r.data.ok ? r.data.items.filter(preselected).map(keyOf) : []));
    });

  function apply() {
    if (!preview.ok) return;
    const picks = preview.items.filter((i) => !i.skip && picked.has(keyOf(i))).map((i) => ({ kind: i.kind, id: i.id }));
    start(async () => {
      const r = await applyBranchBackfill({ target: preview.target.id, picks });
      setConfirm(false);
      if (!r.ok) return void toast.error(r.error);
      setDone({ batchId: r.data.batchId, shortId: r.data.shortId, targetName: r.data.targetName, applied: r.data.applied, skipped: r.data.skipped });
      toast.success(`${r.data.applied} kayıt ${r.data.targetName} şubesine atandı`, { description: `Toplu atama ${r.data.shortId}; Geri al aşağıda` });
      const next = await previewBranchBackfill(preview.target.id);
      if (next.ok) {
        setPreview(next.data);
        setPicked(new Set(next.data.ok ? next.data.items.filter(preselected).map(keyOf) : []));
      }
    });
  }

  function undo(batchId: string) {
    start(async () => {
      const r = await undoBranchBackfill(batchId);
      if (!r.ok) return void toast.error(r.error);
      setDone(null);
      toast.success(`${r.data.restored} kayıt işletme geneline döndü`, r.data.skipped.length ? { description: `${r.data.skipped.length} kayıt dokunulmadı: ${r.data.skipped[0].reason}` } : undefined);
      reload(preview.ok ? preview.target.id : null);
    });
  }

  const recent = preview.recent.filter((b) => !b.undone).slice(0, 3);
  const recentList = recent.length ? (
    <div className="space-y-2">
      <p className="text-[13px] font-medium text-ink-soft">Son toplu atamalar</p>
      <ul className="divide-y divide-line-strong/70 rounded-card bg-surface px-4 ring-1 ring-line">
        {recent.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3 text-sm">
            <span className="text-ink">
              {b.count} kayıt → {b.targetName} <span className="text-ink-mute">· {b.by} · {dateTR(b.at.slice(0, 10))} · {b.shortId}</span>
            </span>
            <Button size="sm" variant="secondary" onClick={() => undo(b.id)} disabled={pending}>
              Geri al
            </Button>
          </li>
        ))}
      </ul>
    </div>
  ) : null;

  if (!preview.ok) {
    return (
      <div className="space-y-4">
        <Notice tone="neutral" title={preview.reason} />
        {recentList}
      </div>
    );
  }

  const selectable = preview.items.filter((i) => !i.skip);
  const chosen = selectable.filter((i) => picked.has(keyOf(i)));
  const toggle = (i: BackfillItem) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(keyOf(i))) n.delete(keyOf(i));
      else n.add(keyOf(i));
      return n;
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Hedef şube" htmlFor="bf-target" className="w-56" hint={`${preview.laterName} ${dateTR(preview.cutoff)} günü açıldı; ondan önceki şubesiz kayıtlar listelenir.`}>
          <Select id="bf-target" value={preview.target.id} onChange={(e) => reload(e.target.value)} disabled={pending}>
            {preview.targets.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {done ? (
        <Notice
          tone="good"
          title={`${done.applied} kayıt ${done.targetName} şubesine atandı`}
          text={`Toplu atama ${done.shortId}. İşlem geçmişinde her kayıt eski → yeni şube ile yazıldı.${done.skipped.length ? ` ${done.skipped.length} kayıt atlandı: ${done.skipped.map((s) => `${s.title} (${s.reason})`).join("; ")}.` : ""}`}
        />
      ) : null}
      {done ? (
        <Button variant="secondary" size="sm" onClick={() => undo(done.batchId)} disabled={pending}>
          Geri al ({done.shortId})
        </Button>
      ) : null}

      {preview.items.length === 0 ? (
        <Notice tone="neutral" title={`${preview.laterName} açılmadan önceki şubesiz kayıt yok`} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-ink-soft tabular">
              {chosen.length} / {selectable.length} kayıt seçili
            </span>
            <span className="flex gap-2">
              <Button size="xs" variant="ghost" onClick={() => setPicked(new Set(selectable.map(keyOf)))} disabled={pending}>
                Hepsini seç
              </Button>
              <Button size="xs" variant="ghost" onClick={() => setPicked(new Set())} disabled={pending}>
                Hiçbirini seçme
              </Button>
            </span>
          </div>
          {BACKFILL_KINDS.map(({ kind, label }) => {
            const rows = preview.items.filter((i) => i.kind === kind);
            if (!rows.length) return null;
            return (
              <section key={kind} aria-label={label} className="space-y-1.5">
                <p className="text-[13px] font-medium text-ink-soft">
                  {label} <span className="text-ink-mute tabular">({rows.length})</span>
                </p>
                <ul className="divide-y divide-line-strong/70 rounded-card bg-surface px-4 ring-1 ring-line">
                  {rows.map((i) => (
                    <li key={keyOf(i)} className="flex items-start gap-3 py-2.5 text-sm">
                      <input
                        type="checkbox"
                        aria-label={`${i.title}: ${preview.target.name}'ya ata`}
                        checked={!i.skip && picked.has(keyOf(i))}
                        disabled={Boolean(i.skip) || pending}
                        onChange={() => toggle(i)}
                        className="mt-0.5 size-4 shrink-0 cursor-pointer rounded accent-accent pointer-coarse:size-5"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium break-words text-ink">{i.title}</span>
                        <span className="block text-xs text-ink-mute tabular">
                          {i.detail} · {i.when}
                        </span>
                        {i.skip ? <span className="mt-0.5 block text-xs font-medium text-warn-ink">Atlanır: {i.skip}</span> : null}
                        {!i.skip && i.review ? <span className="mt-0.5 block text-xs font-medium text-warn-ink">İşaretsiz geldi: {i.review}</span> : null}
                      </span>
                      {i.skip ? <Badge tone="amber">Kapalı dönem</Badge> : null}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => setConfirm(true)} disabled={pending || chosen.length === 0}>
              {chosen.length} kaydı {preview.target.name} şubesine ata
            </Button>
            <span className="text-xs text-ink-mute">İşaretini kaldırdığınız kayıt işletme geneli kalır, dokunulmaz.</span>
          </div>
        </>
      )}

      {recentList}

      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={apply}
        pending={pending}
        tone="primary"
        title={`${chosen.length} kayıt ${preview.target.name} şubesine atanacak`}
        confirmLabel="Ata"
        description="Kayıtların şubesi işletme genelinden hedef şubeye geçer; tutar ve tarih değişmez. Tümü'nün rakamı aynı kalır, şube seçiliyken o şubenin listesi ve kârı değişir. İşlem geçmişine her kayıt yazılır; Geri al aynı ekranda."
      />
    </div>
  );
}
