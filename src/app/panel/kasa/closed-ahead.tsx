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
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { kasaGunIsleriMetin } from "./kapali-metin";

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
  const dil = useDil();
  const m = useMetin(kasaGunIsleriMetin);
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
      toast.success(m.closedAhead.kapaliGunEklendi, { description: m.closedAhead.oGunlerEksikRapor });
    });
  }

  function remove(row: ClosedDayAhead) {
    start(async () => {
      const res = await deleteClosedDayAhead(row.id);
      if (!res.ok) return void toast.error(soz(res.error), { duration: 10_000 });
      setGone(null);
      toast.success(m.closedAhead.kapaliGunSilindi);
    });
  }

  return (
    <Card id={anchor} className="scroll-mt-24">
      <CardHeader
        icon={<CalendarX2 />}
        title={till.name ? m.closedAhead.ileriTarihliKapaliGunler(till.name) : m.closedAhead.ileriTarihliKapaliGunler2}
        description={soz(m.closedAhead.kafeninKapaliOlacagiGunler)}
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
                    <span className="block text-sm font-medium break-words text-ink">{shortRangeTR(r.dateFrom, r.dateTo, dil)}</span>
                    <span className="block text-[13px] break-words text-ink-mute">
                      {[r.title === closedSpecialTitle(null) ? soz(r.title) : r.title, r.ahead ? null : r.ended ? m.closedAhead.bitti : m.closedAhead.basladi].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  {shared ? (
                    <Badge tone="gray" className="shrink-0">
                      {m.closedAhead.butunSubeler}
                    </Badge>
                  ) : null}
                  {deletable ? (
                    <Button size="xs" variant="ghost" onClick={() => setGone(r)} disabled={pending} aria-label={m.closedAhead.kapaliGununuSil(shortRangeTR(r.dateFrom, r.dateTo, dil))}>
                      <Trash2 size={14} aria-hidden="true" />{" "}{m.closedAhead.sil}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-ink-mute">{m.closedAhead.ileriTarihliKapaliGun}</p>
        )}
        <Button variant="secondary" size="sm" onClick={() => setOpen(true)} disabled={pending}>
          <CalendarX2 size={15} aria-hidden="true" />{" "}{m.closedAhead.kapaliGunEkle}
        </Button>
      </CardContent>
      <Dialog
        open={open}
        onClose={() => !pending && setOpen(false)}
        title={till.name ? m.closedAhead.kapaliOlacak(till.name) : soz(m.closedAhead.kafeKapaliOlacak)}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending} className="max-sm:bg-panel">
              {m.closedAhead.vazgec}
            </Button>
            <Button onClick={save} disabled={pending || !from}>
              {pending ? m.closedAhead.kaydediliyor : m.closedAhead.kapaliIsaretle}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-ink-mute">{m.closedAhead.yarindanItibarenTekGun(maxSpan)}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={m.closedAhead.kapaliOlacagiGun} htmlFor="kapali-ileri-bas">
              <Input id="kapali-ileri-bas" type="date" value={from} min={minDate} max={maxDate} onChange={(e) => setFrom(e.target.value)} className="pointer-coarse:h-12" />
            </Field>
            <Field label={m.closedAhead.sonGunIstegeBagli} htmlFor="kapali-ileri-bit">
              <Input id="kapali-ileri-bit" type="date" value={to} min={from || minDate} max={maxDate} onChange={(e) => setTo(e.target.value)} className="pointer-coarse:h-12" />
            </Field>
          </div>
          <Field label={m.closedAhead.notIstegeBagli} htmlFor="kapali-ileri-not">
            <Input id="kapali-ileri-not" value={note} onChange={(e) => setNote(e.target.value)} maxLength={CLOSED_REASON_MAX} placeholder={m.closedAhead.orTadilatBayram} autoComplete="off" />
          </Field>
        </div>
      </Dialog>
      <ConfirmDialog
        open={gone !== null}
        onClose={() => !pending && setGone(null)}
        onConfirm={() => gone && remove(gone)}
        title={m.closedAhead.kapaliGunSilinsinMi}
        description={
          gone
            ? gone.ahead
              ? m.closedAhead.yenidenAcikGunSayilir(rangeTR(gone.dateFrom, gone.dateTo, dil))
              : m.closedAhead.gecmisGunleriDeAcik(rangeTR(gone.dateFrom, gone.dateTo, dil), gone.ended ? m.closedAhead.bitti : m.closedAhead.basladi)
            : undefined
        }
        pending={pending}
      />
    </Card>
  );
}
