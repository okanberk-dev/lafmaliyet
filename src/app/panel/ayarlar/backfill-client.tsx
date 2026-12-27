"use client";

import { useState } from "react";
import { toast } from "sonner";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Select } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { BACKFILL_KINDS, backfillKindLabel, type BackfillItem, preselected } from "@/lib/branch-backfill";
import { applyBranchBackfill, previewBranchBackfill, undoBranchBackfill } from "@/server/actions/branch-backfill";
import type { BackfillPreview } from "@/server/branch-backfill";

import { acilisOncesiKartMetin } from "./acilis-oncesi-metin";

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
  const m = useMetin(acilisOncesiKartMetin);
  const dil = useDil();
  const { tarih } = useBicim();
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
      toast.success(m.atandi(r.data.applied, r.data.targetName), { description: m.atandiBildirim(r.data.shortId) });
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
      // dil-sabit: neden eylemden okuyanın dilinde gelir (src/lib/branch-backfill-dil.ts)
      toast.success(m.geriDondu(r.data.restored), r.data.skipped.length ? { description: m.dokunulmadi(r.data.skipped.length, r.data.skipped[0].reason) } : undefined);
      reload(preview.ok ? preview.target.id : null);
    });
  }

  const recent = preview.recent.filter((b) => !b.undone).slice(0, 3);
  const recentList = recent.length ? (
    <div className="space-y-2">
      <p className="text-[13px] font-medium text-ink-soft">{m.sonAtamalar}</p>
      <ul className="divide-y divide-line-strong/70 rounded-card bg-surface px-4 ring-1 ring-line">
        {recent.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3 text-sm">
            <span className="text-ink">
              {m.atama(b.count, b.targetName)} <span className="text-ink-mute">· {b.by} · {tarih(b.at.slice(0, 10))} · {b.shortId}</span>
            </span>
            <Button size="sm" variant="secondary" onClick={() => undo(b.id)} disabled={pending}>
              {m.geriAl}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  ) : null;

  if (!preview.ok) {
    return (
      <div className="space-y-4">
        {/* dil-sabit: neden sunucudan okuyanın dilinde gelir (src/lib/branch-backfill-dil.ts) */}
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
        <Field label={m.hedef} htmlFor="bf-target" className="w-56" hint={m.hedefIpucu(preview.laterName, tarih(preview.cutoff))}>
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
          title={m.atandi(done.applied, done.targetName)}
          text={`${m.atandiMetni(done.shortId)}${done.skipped.length ? m.atlandi(done.skipped.length, done.skipped.map((s) => `${s.title} (${s.reason})`).join("; ")) : ""}`}
        />
      ) : null}
      {done ? (
        <Button variant="secondary" size="sm" onClick={() => undo(done.batchId)} disabled={pending}>
          {m.geriAlNo(done.shortId)}
        </Button>
      ) : null}

      {preview.items.length === 0 ? (
        <Notice tone="neutral" title={m.subeninYok(preview.laterName)} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-ink-soft tabular">{m.secili(chosen.length, selectable.length)}</span>
            <span className="flex gap-2">
              <Button size="xs" variant="ghost" onClick={() => setPicked(new Set(selectable.map(keyOf)))} disabled={pending}>
                {m.hepsiniSec}
              </Button>
              <Button size="xs" variant="ghost" onClick={() => setPicked(new Set())} disabled={pending}>
                {m.hicbiri}
              </Button>
            </span>
          </div>
          {BACKFILL_KINDS.map(({ kind }) => {
            const label = backfillKindLabel(kind, dil);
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
                        aria-label={m.ataEtiketi(i.title, preview.target.name)}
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
                        {i.skip ? <span className="mt-0.5 block text-xs font-medium text-warn-ink">{m.atlanir(i.skip)}</span> : null}
                        {!i.skip && i.review ? <span className="mt-0.5 block text-xs font-medium text-warn-ink">{m.isaretsiz(i.review)}</span> : null}
                      </span>
                      {i.skip ? <Badge tone="amber">{m.kapaliDonem}</Badge> : null}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => setConfirm(true)} disabled={pending || chosen.length === 0}>
              {m.ataDugmesi(chosen.length, preview.target.name)}
            </Button>
            <span className="text-xs text-ink-mute">{m.kalirNotu}</span>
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
        title={m.onayBaslik(chosen.length, preview.target.name)}
        confirmLabel={m.ata}
        description={m.onayMetni}
      />
    </div>
  );
}
