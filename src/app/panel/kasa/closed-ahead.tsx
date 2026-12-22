"use client";

import { CalendarX2, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form";
import { CLOSED_REASON_MAX, closedSpecialTitle } from "@/lib/closed-days";
import { isYeriMetni } from "@/lib/sube-tipi";
import { rangeTR, shortRangeTR } from "@/lib/takvim";
import { deleteClosedDayAhead, saveClosedDayAhead } from "@/server/actions/special-days";
import type { ClosedDayAhead } from "@/server/special-days";

/*
 * Kasa raporu › İleri tarihli kapalı günler (docs/KASA-RAPORU.md › İleri tarihli kapalı günler; yönetici ve müdür).
 * Özel günler bölümü 4 Aralık 2026'da kaldırıldı (L5); kafe kapalı günü buraya taşındı. Satır şubenin (formun kasası;
 * müdür kendi şubesinde); bütün şubelerin eski satırı "Bütün şubeler" etiketiyle görünür, onu yalnız yönetici siler.
 * Geçmiş gün burada değil: Kasa raporu'nda o günü açıp "Kafe kapalıydı".
 */

export function ClosedAheadCard({
  anchor,
  till,
  rows,
  minDate,
  maxDate,
  maxSpan,
  canDeleteShared,
  isTuru,
}: {
  /** Kartın çapası (/panel/ozel-gunler buraya yönlenir); "Tümü"de ilk şubede "kapali-gunler" */
  anchor: string;
  /** Formun kasası: satır bu şubeye yazılır; birden çok şube açıkken adı başlıkta (tek şubede null) */
  till: { id: string; name: string | null };
  rows: ClosedDayAhead[];
  minDate: string;
  maxDate: string;
  maxSpan: number;
  /** Bütün şubelerin satırını silebilir (yalnız yönetici; müdürde düğme yok, sunucu da reddeder) */
  canDeleteShared: boolean;
  /** Şubenin iş türü: metinler kafede "kafe", mağazada "mağaza" der (src/lib/sube-tipi.ts isYeriMetni) */
  isTuru?: string | null;
}) {
  const soz = (metin: string) => isYeriMetni(metin, isTuru);
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [gone, setGone] = useState<ClosedDayAhead | null>(null);
  const [pending, start] = useActionTransition();

  function save() {
    start(async () => {
      const res = await saveClosedDayAhead({ dateFrom: from, dateTo: to || null, note: note.trim() || null, branchId: till.id });
      if (!res.ok) return void toast.error(soz(res.error), { duration: 10_000 });
      setOpen(false);
      setFrom("");
      setTo("");
      setNote("");
      toast.success("Kapalı gün eklendi", { description: "O günler eksik rapor ve kontrol listesi uyarılarına girmez." });
    });
  }

  function remove(row: ClosedDayAhead) {
    start(async () => {
      const res = await deleteClosedDayAhead(row.id);
      if (!res.ok) return void toast.error(soz(res.error), { duration: 10_000 });
      setGone(null);
      toast.success("Kapalı gün silindi");
    });
  }

  return (
    <Card id={anchor} className="scroll-mt-24">
      <CardHeader
        icon={<CalendarX2 />}
        title={till.name ? `İleri tarihli kapalı günler · ${till.name}` : "İleri tarihli kapalı günler"}
        description={soz("Kafenin kapalı olacağı günler: eksik rapor ve kontrol listesi uyarılarına girmez.")}
      />
      <CardContent className="space-y-3">
        {rows.length ? (
          <ul className="-mx-1 divide-y divide-line rounded-card bg-surface ring-1 ring-line">
            {rows.map((r) => {
              // yönetici-kapsamı: genel ortak gün okunur; silmesi canDeleteShared
              const shared = r.branchId === null;
              const deletable = !shared || canDeleteShared;
              return (
                <li key={r.id} className="flex min-h-11 items-center gap-2 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium break-words text-ink">{shortRangeTR(r.dateFrom, r.dateTo)}</span>
                    <span className="block text-[13px] break-words text-ink-mute">
                      {[r.title === closedSpecialTitle(null) ? soz(r.title) : r.title, r.ahead ? null : r.ended ? "bitti" : "başladı"].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  {shared ? (
                    <Badge tone="gray" className="shrink-0">
                      Bütün şubeler
                    </Badge>
                  ) : null}
                  {deletable ? (
                    <Button size="xs" variant="ghost" onClick={() => setGone(r)} disabled={pending} aria-label={`${shortRangeTR(r.dateFrom, r.dateTo)} kapalı gününü sil`}>
                      <Trash2 size={14} aria-hidden="true" /> Sil
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-ink-mute">İleri tarihli kapalı gün yok.</p>
        )}
        <Button variant="secondary" size="sm" onClick={() => setOpen(true)} disabled={pending}>
          <CalendarX2 size={15} aria-hidden="true" /> Kapalı gün ekle
        </Button>
      </CardContent>
      <Dialog
        open={open}
        onClose={() => !pending && setOpen(false)}
        title={till.name ? `${till.name} kapalı olacak` : soz("Kafe kapalı olacak")}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending} className="max-sm:bg-panel">
              Vazgeç
            </Button>
            <Button onClick={save} disabled={pending || !from}>
              {pending ? "Kaydediliyor…" : "Kapalı işaretle"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-ink-mute">Yarından itibaren; tek gün ya da en çok {maxSpan} gün. Geçmiş bir gün için Kasa raporu&apos;nda o günü açın.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Kapalı olacağı gün" htmlFor="kapali-ileri-bas">
              <Input id="kapali-ileri-bas" type="date" value={from} min={minDate} max={maxDate} onChange={(e) => setFrom(e.target.value)} className="pointer-coarse:h-12" />
            </Field>
            <Field label="Son gün (isteğe bağlı)" htmlFor="kapali-ileri-bit">
              <Input id="kapali-ileri-bit" type="date" value={to} min={from || minDate} max={maxDate} onChange={(e) => setTo(e.target.value)} className="pointer-coarse:h-12" />
            </Field>
          </div>
          <Field label="Not (isteğe bağlı)" htmlFor="kapali-ileri-not">
            <Input id="kapali-ileri-not" value={note} onChange={(e) => setNote(e.target.value)} maxLength={CLOSED_REASON_MAX} placeholder="ör. tadilat, bayram" autoComplete="off" />
          </Field>
        </div>
      </Dialog>
      <ConfirmDialog
        open={gone !== null}
        onClose={() => !pending && setGone(null)}
        onConfirm={() => gone && remove(gone)}
        title="Kapalı gün silinsin mi?"
        description={
          gone
            ? gone.ahead
              ? `${rangeTR(gone.dateFrom, gone.dateTo)} yeniden açık gün sayılır; raporu beklenir.`
              : `${rangeTR(gone.dateFrom, gone.dateTo)} ${gone.ended ? "bitti" : "başladı"}: geçmiş günleri de açık sayılır, raporu girilmemiş günler için eksik rapor uyarıları geri gelir.`
            : undefined
        }
        pending={pending}
      />
    </Card>
  );
}
