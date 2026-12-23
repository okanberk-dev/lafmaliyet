"use client";

import { ClipboardList, Pencil, Trash2, Undo2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Badge, type Tone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { stampTR } from "@/lib/cash-report";
import { genitive } from "@/lib/recipe-change";
import { istekBasligi, istekNotuMetni, kararNotu } from "@/lib/istek-gorunumu";
import { istekDurumuMetin } from "@/lib/personel-istek-metin";
import type { StaffRequestStatus } from "@/lib/staff-requests";
import { requestCashDelete } from "@/server/actions/cash-requests";
import { withdrawStaffRequest } from "@/server/actions/staff-requests";
import type { MyCashRequest, OtherPending, OwnCorrection, OwnDelete } from "@/server/data/cash-requests";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { kasaGunIsleriMetin } from "./kapali-metin";

/*
 * Personelin kasa raporu istekleri (docs/KASA-RAPORU.md › Sonradan düzeltme ve silme isteği): kayıtlı raporun altında
 * bekleyen öneri ve silme isteği şeridi, "Silinmesini iste" penceresi ve sayfanın altındaki İsteklerim kartı. Yalnız
 * kişinin kendi yazdığı sayılar gelir; başkasının isteğinden yalnız adı ve türü.
 */

export const REQUEST_TONE: Record<StaffRequestStatus, Tone> = {
  pending: "amber",
  approved: "green",
  done: "green",
  rejected: "red",
  withdrawn: "gray",
  superseded: "gray",
  expired: "gray",
  cancelled: "gray",
  revoked: "gray",
};

/** Yeni bir istemci anahtarı (çift dokunuş ikinci istek açmaz) */
export function newClientKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Bekleyen isteği geri çeker (ortak eylem); tek dokunuş, onay sormaz (yeniden gönderilebilir) */
function useWithdraw() {
  const [pending, start] = useActionTransition();
  const withdraw = (id: number, done: string) =>
    start(async () => {
      const res = await withdrawStaffRequest(id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(done);
    });
  return [pending, withdraw] as const;
}

/**
 * Kayıtlı raporun altında bekleyen istekler: kişinin kendi düzeltme önerisi (değişen satırlar ve sonuç, "Öneriyi
 * düzenle", "Geri çek"), kendi silme isteği ("Geri çek") ve başkalarının bekleyen istekleri (yalnız adı)
 */
export function PendingRequests({ own, others, onEdit }: { own: (OwnCorrection | OwnDelete)[]; others: OtherPending[]; onEdit: (c: OwnCorrection) => void }) {
  const dil = useDil();
  const m = useMetin(kasaGunIsleriMetin);
  const [pending, withdraw] = useWithdraw();
  if (!own.length && !others.length) return null;
  return (
    <div className="space-y-2">
      {own.map((r) =>
        r.kind === "kasa-duzeltme" ? (
          // Kendi isteğinin durumu: uyarı değil, nötr (docs/planlar/ux-sade.md Ek A 108)
          <Notice
            key={r.id}
            tone="neutral"
            size="sm"
            live="polite"
            title={m.cashRequests.duzeltmeOnerinizOnayBekliyor(stampTR(r.createdAt, dil))}
            text={
              <>
                <span className="block space-y-0.5">
                  {r.lines.map((l) => (
                    <span key={l} className="block break-words">
                      {l}
                    </span>
                  ))}
                  {r.result ? <span className="block font-medium text-ink">{r.result}</span> : null}
                  {r.carry ? <span className="block">{r.carry}</span> : null}
                </span>
                {r.message ? <span className="mt-1 block break-words text-ink-mute">{m.cashRequests.neden(r.message)}</span> : null}
                <span className="mt-1.5 flex flex-wrap gap-2">
                  <Button size="xs" variant="secondary" onClick={() => onEdit(r)} disabled={pending}>
                    <Pencil size={14} />{" "}{m.cashRequests.oneriyiDuzenle}
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => withdraw(r.id, m.cashRequests.duzeltmeOnerinizGeriCekildi)} disabled={pending}>
                    <Undo2 size={14} />{" "}{m.cashRequests.geriCek}
                  </Button>
                </span>
              </>
            }
          />
        ) : (
          <Notice
            key={r.id}
            tone="neutral"
            size="sm"
            live="polite"
            title={m.cashRequests.silmeIsteginizOnayBekliyor(stampTR(r.createdAt, dil))}
            text={r.message ? <span className="break-words">{m.cashRequests.neden(r.message)}</span> : undefined}
            action={
              <Button size="xs" variant="ghost" onClick={() => withdraw(r.id, m.cashRequests.silmeIsteginizGeriCekildi)} disabled={pending}>
                <Undo2 size={14} />{" "}{m.cashRequests.geriCek}
              </Button>
            }
          />
        ),
      )}
      {others.map((o, i) => (
        <Notice
          key={i}
          tone="neutral"
          size="sm"
          title={o.kind === "kasa-silme" ? m.cashRequests.raporunSilinmesiniIstediOnay(o.requestedByName) : m.cashRequests.duzeltmeOnerisiOnayBekliyor(genitive(o.requestedByName, dil))}
        />
      ))}
    </div>
  );
}

/** "Silinmesini iste": neden zorunlu; rapor silinene kadar yerinde kalır. İstek formun kasasının raporuna (`branchId`) */
export function DeleteRequestButton({ date, revision, branchId = null, label }: { date: string; revision: number; branchId?: string | null; label: string }) {
  const m = useMetin(kasaGunIsleriMetin);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState(newClientKey);
  const [pending, start] = useActionTransition();

  function send() {
    const r = reason.trim();
    if (r.length < 3) return setError(m.cashRequests.nedeniniYazin);
    start(async () => {
      const res = await requestCashDelete({ date, baseRevision: revision, branchId, message: r, clientKey: key });
      if (!res.ok) return void toast.error(res.error, { duration: 10_000 });
      toast.success(m.cashRequests.silmeIstegiGonderildi, { description: m.cashRequests.yoneticiSileneKadarRapor });
      setOpen(false);
      setReason("");
      setKey(newClientKey());
    });
  }

  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)} className="text-ink-mute pointer-coarse:min-h-11">
        <Trash2 size={14} />{" "}{m.cashRequests.silinmesiniIste}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={m.cashRequests.buRaporSilinsinMi}
        description={label}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending} className="max-sm:bg-panel">
              {m.cashRequests.vazgec}
            </Button>
            <Button variant="danger" onClick={send} disabled={pending}>
              {pending ? m.cashRequests.gonderiliyor : m.cashRequests.silmeIstegiGonder}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-ink-mute">{m.cashRequests.yanlisGuneYaDa}</p>
          <Field label={m.cashRequests.neden2} htmlFor="k-delete-reason" error={error ?? undefined}>
            <Textarea
              id="k-delete-reason"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setError(null);
              }}
              rows={3}
              maxLength={500}
            />
          </Field>
        </div>
      </Dialog>
    </>
  );
}

/**
 * İsteklerim (kasa sayfasının altında, `#isteklerim`): son 7 günün kasa istekleri, başlık, durum ve yöneticinin notu;
 * bekleyende "Geri çek". Liste boşsa kart çizilmez.
 */
export function MyCashRequests({ requests }: { requests: MyCashRequest[] }) {
  const dil = useDil();
  const m = useMetin(kasaGunIsleriMetin);
  const [pending, withdraw] = useWithdraw();
  if (!requests.length) return null;
  const waiting = requests.filter((r) => r.status === "pending").length;
  return (
    <Card id="isteklerim">
      <CardHeader icon={<ClipboardList />} title={m.cashRequests.isteklerim} description={waiting ? m.cashRequests.isteginizYoneticininOnayini(waiting) : m.cashRequests.son7GununKasa} />
      <ul className="divide-y divide-line border-t border-line">
        {requests.map((r) => (
          <li key={r.id} className="flex flex-wrap items-start gap-x-3 gap-y-1.5 px-5 py-3 text-sm">
            <div className="min-w-0 flex-1 basis-56">
              <p className="font-medium break-words text-ink">{istekBasligi(r, dil)}</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-mute">
                <Badge tone={REQUEST_TONE[r.status]} dot>
                  {istekDurumuMetin(dil)[r.status]}
                </Badge>
                <span className="tabular">{stampTR(r.status === "pending" ? r.createdAt : r.updatedAt, dil)}</span>
              </p>
              {r.reviewNote ? (
                <p className="mt-1 text-[13px] break-words text-ink-soft">
                  {/* Yalnız kararın notu yöneticinin; kapanma, kaldırılma ve sıfırlama notları sistemin */}
                  {kararNotu(r.status) ? m.cashRequests.yonetici(r.reviewNote) : istekNotuMetni({ status: r.status, reviewNote: r.reviewNote }, dil)}
                </p>
              ) : null}
            </div>
            {r.status === "pending" ? (
              <Button size="sm" variant="ghost" onClick={() => withdraw(r.id, m.cashRequests.istekGeriCekildi)} disabled={pending}>
                <Undo2 size={14} />{" "}{m.cashRequests.geriCek}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </Card>
  );
}
