"use client";

import { DoorClosed, Undo2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { CLOSED_REASON_MAX, closedDialogText, closedEndedTitle } from "@/lib/closed-days";
import { istekNotu } from "@/lib/istek-gorunumu";
import { longDateTR } from "@/lib/reminders";
import { isYeriMetni } from "@/lib/sube-tipi";
import { markClosedDay, requestClosedDay } from "@/server/actions/closed-days";
import { withdrawStaffRequest } from "@/server/actions/staff-requests";

import { newClientKey } from "./cash-requests";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { kasaGunIsleriMetin } from "./kapali-metin";

/*
 * Kasa raporu › raporsuz gün: "Kafe kapalıydı" (docs/KASA-RAPORU.md › Kafe kapalıydı). Personel yalnız dün için
 * bildirir (yöneticinin onayına gider; bekleyen bildirimi geri çekebilir); yönetici raporsuz bir günü doğrudan işaretler,
 * pencerede o günün izleri uyarı olarak görünür. Form yerinde kalır: kafe açıktıysa rapor girilir.
 */

/** Çubuğun kasası: bildirim ve işaret bu şubeye yazılır; birden çok şube açıkken adı metne girer (tek şubede null) */
type Till = { id: string; name: string | null };

/** `isTuru`: şubenin iş türü; metinler kafede "kafe", mağazada "mağaza" der (src/lib/sube-tipi.ts isYeriMetni) */
export type ClosedDayBarProps = { isTuru?: string | null } & (
  | { role: "staff"; date: string; till: Till; marked: boolean; pending: { id: number; by: string; mine: boolean } | null; rejected: { note: string | null } | null; ended: { status: string; note: string | null } | null; canAsk: boolean }
  | { role: "admin"; date: string; till: Till; marked: boolean; warnings: string[] }
);

export function ClosedDayBar(p: ClosedDayBarProps) {
  const dil = useDil();
  const m = useMetin(kasaGunIsleriMetin);
  const soz = (metin: string) => isYeriMetni(metin, p.isTuru);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [key, setKey] = useState(newClientKey);
  const [pending, start] = useActionTransition();

  if (p.marked) {
    return (
      <Notice tone="neutral" title={m.closedDay.isaretli(longDateTR(p.date, dil), p.till.name ? m.closedDay.kapali(p.till.name) : soz(m.closedDay.kafeKapali))} text={soz(m.closedDay.kafeAciktiysaRaporuGirin)} />
    );
  }

  function send() {
    start(async () => {
      const res = p.role === "staff" ? await requestClosedDay({ date: p.date, reason: reason.trim() || null, clientKey: key, branchId: p.till.id }) : await markClosedDay({ date: p.date, note: reason.trim() || null, branchId: p.till.id });
      if (!res.ok) return void toast.error(soz(res.error), { duration: 10_000 });
      setOpen(false);
      setReason("");
      setKey(newClientKey());
      toast.success(p.role === "staff" ? m.closedDay.yoneticiyeGonderildi : m.closedDay.gunKapaliIsaretlendi, {
        description: p.role === "staff" ? m.closedDay.onaylanincaEksikRaporUyarisi : m.closedDay.eksikRaporVeKontrol,
      });
    });
  }

  function withdraw(id: number) {
    start(async () => {
      const res = await withdrawStaffRequest(id);
      if (!res.ok) return void toast.error(res.error, { duration: 10_000 });
      toast.success(m.closedDay.bildirimGeriCekildi);
    });
  }

  // Tek satır: durum (başlık) ve varsa tek eylem
  let title: string;
  let action: ReactNode = undefined;
  if (p.role === "staff" && p.pending) {
    title = p.pending.mine ? m.closedDay.kapaliydiDedinizOnayBekliyor : m.closedDay.kapaliydiDediOnayBekliyor(p.pending.by);
    if (p.pending.mine) {
      action = (
        <Button size="xs" variant="ghost" onClick={() => withdraw(p.pending!.id)} disabled={pending}>
          <Undo2 size={14} aria-hidden="true" />{" "}{m.closedDay.geriCek}
        </Button>
      );
    }
  } else if (p.role === "staff" && p.rejected) {
    title = m.closedDay.yoneticiBildirimiReddettiRaporu(p.rejected.note ? `: ${p.rejected.note}` : "");
  } else if (p.role === "staff" && p.ended) {
    // Geri alınan ya da kapanan bildirimden sonra düğme yok: aynı gün yeniden bildirilemez (denetim 13 Kasım SB-X1)
    title = closedEndedTitle(p.ended.status, p.ended.note === null ? null : istekNotu(p.ended.note, dil), dil);
  } else if (p.role === "staff" && !p.canAsk) {
    return null;
  } else {
    // Birden çok şube açıkken hangi şubenin kapalı olduğu sorulur (işaret yalnız o şubeye yazılır)
    const place = p.till.name ?? soz(m.closedDay.kafe);
    title = p.role === "staff" ? m.closedDay.dunKapaliMiydi(place) : m.closedDay.buGunKapaliMiydi(place);
    action = (
      <Button size="xs" variant="ghost" onClick={() => setOpen(true)} disabled={pending}>
        <DoorClosed size={14} aria-hidden="true" /> {soz(m.closedDay.kafeKapaliydi)}
      </Button>
    );
  }

  return (
    <>
      <Notice tone="neutral" title={title} action={action} />
      <Dialog
        open={open}
        onClose={() => !pending && setOpen(false)}
        title={p.till.name ? m.closedDay.kapaliydi(p.till.name) : soz(m.closedDay.kafeKapaliydi)}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending} className="max-sm:bg-panel">
              {m.closedDay.vazgec}
            </Button>
            <Button onClick={send} disabled={pending}>
              {pending ? m.closedDay.gonderiliyor : p.role === "staff" ? m.closedDay.yoneticiyeGonder : m.closedDay.kapaliIsaretle}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-ink-mute">
            {p.role === "staff" ? soz(closedDialogText(p.date, dil)) : m.closedDay.icinEksikKasaRaporu(longDateTR(p.date, dil))}
          </p>
          {/* // yönetici-kapsamı: sube görünüm düzeyi */}
          {p.role === "admin" && p.warnings.length ? (
            <Notice
              tone="warn"
              size="sm"
              title={p.warnings[0]}
              text={
                p.warnings.length > 1
                  ? p.warnings.slice(1).map((w) => (
                      <span key={w} className="block break-words">
                        {w}
                      </span>
                    ))
                  : undefined
              }
            />
          ) : null}
          <Field label={m.closedDay.nedenIstegeBagli} htmlFor="kapali-neden">
            <Input id="kapali-neden" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={CLOSED_REASON_MAX} placeholder={m.closedDay.orTadilatElektrikKesintisi} autoComplete="off" />
          </Field>
        </div>
      </Dialog>
    </>
  );
}
