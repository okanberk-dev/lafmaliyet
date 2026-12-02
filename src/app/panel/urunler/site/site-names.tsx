"use client";

import { ArrowRight, Languages, Undo2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { tryAction } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { dateTimeTR, num } from "@/lib/format";
import { cleanSiteName } from "@/lib/site-menu/create";
import { CONFIDENCE_TEXT, nameClashes, nameProblem, SITE_RENAME_UNSUPPORTED, type RenameBatch, type RenameRow } from "@/lib/site-menu/rename";
import { applySiteNames, undoSiteNames } from "@/server/actions/site-menu";

const TONE = { high: "green", medium: "blue", low: "amber" } as const;

/**
 * Site menüsü › "ModPOS adları" (docs/SITE-MENU.md › Sitedeki ad): sahibin onayına sunulan eşleme listesi
 * (src/lib/site-menu/rename.ts) önizlemede; her satırın yeni adı düzeltilebilir, seçilenler "Önizle ve uygula" →
 * "Onayla" ile siteye yazılır. Site, uygulama ve kasa (AsilPOS) yeni adı gösterir; panel ürünlerinin adı değişmez.
 * Son uygulamalar geri alınabilir.
 */
export function SiteNames({
  configured,
  renameOk,
  rows,
  done,
  items,
  batches,
}: {
  configured: boolean;
  renameOk: boolean;
  rows: RenameRow[];
  /** Adı zaten önerilen olan kalem sayısı */
  done: number;
  /** Sitenin son listesi (aynı ad denetimi ve geri almanın adları) */
  items: { id: string; name: string }[];
  batches: RenameBatch[];
}) {
  const [chosen, setChosen] = useState(() => new Set(rows.filter((r) => r.selected).map((r) => r.id)));
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((r) => [r.id, r.proposed])));
  const [preview, setPreview] = useState(false);
  const [undoAt, setUndoAt] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState<{ id: string; name: string; error: string }[]>([]);

  const changes = useMemo(
    () =>
      rows
        .filter((r) => chosen.has(r.id))
        .map((r) => ({ id: r.id, name: cleanSiteName(names[r.id] ?? r.proposed), expectName: r.current, current: r.current }))
        .filter((c) => c.name !== c.current),
    [rows, chosen, names],
  );
  const problems = changes.filter((c) => nameProblem(c.name));
  const clashes = nameClashes(changes, items);
  const itemName = useMemo(() => new Map(items.map((i) => [i.id, i.name])), [items]);
  const canApply = configured && renameOk && changes.length > 0 && !problems.length && !clashes.length;

  async function apply() {
    setPending(true);
    const res = await tryAction(() => applySiteNames(changes.map(({ id, name, expectName }) => ({ id, name, expectName }))));
    setPending(false);
    if (!res) return;
    if (!res.ok) return void toast.error(res.error);
    setPreview(false);
    setFailed(res.data.failed);
    if (res.data.done.length) toast.success(`${num(res.data.done.length)} kalemin adı sitede değişti`, { description: "Site, uygulama ve kasalar yeni adları birkaç dakikada gösterir." });
    if (res.data.failed.length) toast.error(`${num(res.data.failed.length)} kalem değişmedi`, { description: "Nedenleri listenin üstünde." });
  }

  async function undo(at: string) {
    setPending(true);
    const res = await tryAction(() => undoSiteNames(at));
    setPending(false);
    if (!res) return;
    setUndoAt(null);
    if (!res.ok) return void toast.error(res.error);
    setFailed(res.data.failed);
    toast.success(`${num(res.data.done.length)} kalem eski adına döndü`, {
      description: res.data.skipped ? `${num(res.data.skipped)} kalem atlandı: adı sitede sonradan değişmiş.` : undefined,
    });
  }

  const undoable = batches.filter((b) => !b.undoneAt && !b.undoOf);
  const undoBatch = undoAt ? batches.find((b) => b.at === undoAt) : null;

  return (
    <Card>
      <CardHeader
        icon={<Languages />}
        title="Eski kasa adları"
        description="Eski kasadaki (çoğu İngilizce) adlar laffogato.net'te, uygulamada ve kasada aynı olsun. Boy adın parçası değildir: “Iced Americano”, M ve L kalemin boyu. Eski kasada da Türkçe olan adlar listede yok, aynen kalır. Panel ürünlerinin adı değişmez."
        meta={
          <span className="tabular">
            {num(chosen.size)} / {num(rows.length)} seçili
          </span>
        }
        actions={
          rows.length ? (
            <Button size="sm" onClick={() => setPreview(true)} disabled={!canApply || pending}>
              Önizle ve uygula ({num(changes.length)})
            </Button>
          ) : undefined
        }
      />
      <CardContent className="space-y-3 text-sm">
        {!configured ? null : !renameOk ? <Notice tone="neutral" size="sm" title={SITE_RENAME_UNSUPPORTED} /> : null}
        {done ? <p className="text-[13px] text-ink-mute">{num(done)} kalemin adı sitede zaten önerilen ad.</p> : null}
        {failed.length ? (
          <Notice tone="warn" size="sm" live="polite" title={`${num(failed.length)} kalemin adı değişmedi`}>
            <ul className="space-y-1">
              {failed.map((f) => (
                <li key={f.id}>
                  {itemName.get(f.id) ?? f.id} → {f.name}: {f.error}
                </li>
              ))}
            </ul>
          </Notice>
        ) : null}
        {clashes.length ? (
          <Notice
            tone="bad"
            size="sm"
            live="polite"
            title="Aynı ad iki kalemde olamaz"
            text={clashes.map((c) => `${c.name} (${c.id}) · ${itemName.get(c.with) ?? c.with} (${c.with})`).join("; ")}
          />
        ) : null}
        {!rows.length ? <p className="text-[13px] text-ink-mute">Önerilecek ad kalmadı: listedeki kalemlerin hepsi sitede önerilen adı taşıyor.</p> : null}
      </CardContent>
      {rows.length ? (
        <ul className="divide-y divide-line border-t border-line">
          {rows.map((r) => {
            const value = names[r.id] ?? r.proposed;
            const problem = chosen.has(r.id) ? nameProblem(value) : null;
            return (
              <li key={r.id} className="px-5 py-3">
                <div className="flex items-start gap-3">
                  <Checkbox
                    label={<span className="sr-only">{`${r.current} → ${value} uygulansın`}</span>}
                    checked={chosen.has(r.id)}
                    onChange={(e) =>
                      setChosen((cur) => {
                        const next = new Set(cur);
                        if (e.target.checked) next.add(r.id);
                        else next.delete(r.id);
                        return next;
                      })
                    }
                    className="mt-2"
                  />
                  <div className="grid min-w-0 flex-1 gap-x-4 gap-y-1.5 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.2fr)] sm:items-center">
                    <span className="min-w-0">
                      <span className="font-medium text-ink">{r.current}</span>
                      <span className="block text-xs text-ink-mute">
                        {r.categoryLabel} · {r.id} · eski kasa: {r.modpos || "yok"}
                      </span>
                    </span>
                    <ArrowRight size={15} className="hidden text-ink-quiet sm:block" aria-hidden="true" />
                    <span className="flex min-w-0 items-center gap-2">
                      <Input
                        aria-label={`${r.current} için yeni ad`}
                        value={value}
                        maxLength={120}
                        onChange={(e) => setNames((cur) => ({ ...cur, [r.id]: e.target.value }))}
                        aria-invalid={problem ? true : undefined}
                        className="min-w-0 flex-1"
                      />
                      <Badge tone={TONE[r.confidence]}>{CONFIDENCE_TEXT[r.confidence]}</Badge>
                    </span>
                  </div>
                </div>
                {problem ? <p className="mt-1 pl-7 text-xs text-bad">{problem}</p> : null}
                {r.note ? <p className="mt-1 pl-7 text-xs text-ink-mute">{r.note}</p> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {rows.length || undoable.length ? (
        <CardFooter>
          <span className="flex flex-wrap gap-2">
            {rows.length ? (
              <>
                <Button size="sm" variant="ghost" onClick={() => setChosen(new Set(rows.map((r) => r.id)))}>
                  Tümünü seç
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setChosen(new Set())} disabled={!chosen.size}>
                  Seçimi temizle
                </Button>
              </>
            ) : null}
            {undoable.slice(0, 3).map((b) => (
              <Button key={b.at} size="sm" variant="ghost" onClick={() => setUndoAt(b.at)} disabled={pending || !renameOk}>
                <Undo2 size={15} aria-hidden="true" /> Geri al: {dateTimeTR(b.at)} ({num(b.rows.length)} kalem)
              </Button>
            ))}
          </span>
        </CardFooter>
      ) : null}

      <Dialog
        open={preview}
        onClose={() => setPreview(false)}
        size="lg"
        title={`${num(changes.length)} kalemin adı değişsin mi?`}
        description="Yeni adlar laffogato.net'e yazılır; site, uygulama ve kasalar birkaç dakikada gösterir. Sitede bu arada adı değişen kalem yazılmaz. Sonradan “Geri al” ile eski adlara dönülür."
        footer={
          <>
            <Button variant="ghost" onClick={() => setPreview(false)} disabled={pending}>
              Vazgeç
            </Button>
            <Button onClick={() => void apply()} disabled={!canApply || pending}>
              {pending ? "Uygulanıyor…" : "Onayla"}
            </Button>
          </>
        }
      >
        <ul className="divide-y divide-line text-sm">
          {changes.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 py-2">
              <span className="text-ink-soft">{c.current}</span>
              <ArrowRight size={14} className="text-ink-quiet" aria-hidden="true" />
              <span className="font-medium text-ink">{c.name}</span>
            </li>
          ))}
        </ul>
      </Dialog>

      <ConfirmDialog
        open={!!undoBatch}
        onClose={() => setUndoAt(null)}
        onConfirm={() => (undoAt ? void undo(undoAt) : undefined)}
        pending={pending}
        tone="primary"
        confirmLabel="Geri al"
        title="Adlar eskisine dönsün mü?"
        description={
          undoBatch
            ? `${dateTimeTR(undoBatch.at)} uygulaması (${undoBatch.by}, ${num(undoBatch.rows.length)} kalem) geri alınır: ${undoBatch.rows
                .slice(0, 8)
                .map((r) => `${r.to} → ${r.from}`)
                .join("; ")}${undoBatch.rows.length > 8 ? "…" : ""}. Adı sitede sonradan değişen kalem atlanır.`
            : undefined
        }
      />
    </Card>
  );
}
