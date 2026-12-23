"use client";

import { ExternalLink, MicVocal, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { useMetin, useDil } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Textarea } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { stampTR } from "@/lib/cash-report";
import { onayMetin } from "@/lib/onaylar-metin";
import { genitive } from "@/lib/recipe-change";
import { reviewKaraokeDeleteRequest } from "@/server/actions/karaoke";
import type { KaraokeDeleteCard } from "@/server/data/karaoke-requests";

/*
 * Onaylar › Karaoke (yalnız yönetici; denetim E-15, docs/KARAOKE.md › Sayacı silmek): personelin açılışından 10 dakika
 * sonra silinmesini istediği panel sayacı. Önce sayacın kendisi (ad, saat, kişi, kimin açtığı, bugünkü durumu ve
 * istekten sonra ne değiştiği), sonra isteyen ve neden. Sayaç arada silindiyse tek düğme "Kapat". Not personele
 * görünür (tutar yazılmaz).
 */

export function KaraokeRequestCards({ cards }: { cards: KaraokeDeleteCard[] }) {
  const m = useMetin(onayMetin);
  return (
    <Card>
      <CardHeader
        icon={<MicVocal />}
        title={m.karaoke}
        description={m.personelinSilinmesiniIstedigiSayaclar}
      />
      <div className="divide-y divide-line border-t border-line">
        {cards.map((c) => (
          <KaraokeDeleteItem key={c.id} card={c} />
        ))}
      </div>
    </Card>
  );
}

function KaraokeDeleteItem({ card }: { card: KaraokeDeleteCard }) {
  const dil = useDil();
  const m = useMetin(onayMetin);
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useActionTransition();
  const who = genitive(card.requestedByName, dil);
  function decide(decision: "approve" | "reject") {
    start(async () => {
      const res = await reviewKaraokeDeleteRequest({ id: card.id, seenVersion: card.version, decision, note: note.trim() || null });
      if (!res.ok) return void toast.error(res.error, { duration: 10_000 });
      const status = res.data.status;
      toast.success(status === "gone" ? m.istekKapandiSayacZaten : status === "approved" ? m.sayacSilindi : m.istegiReddedildi(who));
    });
  }
  return (
    <article id={`istek-${card.id}`} className="scroll-mt-24 space-y-3 px-5 py-4">
      <div className="space-y-1">
        <h3 className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ink">
          <span className="min-w-0 break-words">
            {card.name} · <span className="tabular">{card.when}</span>
          </span>
          <Badge tone="gray">{m.karaokeSayaci}</Badge>
          <Badge tone="red">{m.silme}</Badge>
        </h3>
        <p className="text-sm font-medium text-ink tabular">
          {card.openedText}
          {card.guests ? m.kisi(card.guests) : ""} · {card.stateText}
        </p>
        <p className="text-[13px] text-ink-mute tabular">
          {m.istediBekliyor(card.requestedByName, stampTR(card.createdAt, dil), card.waited)}
        </p>
        {card.message ? <p className="text-sm break-words text-ink-soft">{m.neden(card.message)}</p> : null}
        <Link
          href="/panel/karaoke"
          className="inline-flex items-center gap-1 text-[13px] font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink pointer-coarse:py-2.5"
        >
          <ExternalLink size={14} aria-hidden="true" /> {m.karaokeEkrani}
        </Link>
      </div>
      {card.gone ? (
        <Notice tone="neutral" size="sm" title={m.sayacZatenSilinmis} />
      ) : card.changed.length || card.otherPending.length ? (
        <Notice
          tone="warn"
          size="sm"
          title={card.changed.length ? m.istektenSonraDegisti : m.ayniSayacinSilinmesiniDe(card.otherPending.join(", "))}
          text={
            card.changed.length ? (
              <>
                {card.changed.map((c) => (
                  <span key={c} className="block">
                    {c}
                  </span>
                ))}
                {card.otherPending.length ? <span className="block">{m.ayniSayacinSilinmesiniDe(card.otherPending.join(", "))}</span> : null}
              </>
            ) : undefined
          }
        />
      ) : null}
      {!card.gone ? (
        <Field label={m.notIstegeBagliPersonele} htmlFor={`karaoke-not-${card.id}`}>
          <Textarea id={`karaoke-not-${card.id}`} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={300} />
        </Field>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        {card.gone ? (
          <Button variant="secondary" onClick={() => decide("approve")} disabled={pending}>
            {m.kapat}
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={() => decide("reject")} disabled={pending}>
              <X size={15} /> {m.reddet}
            </Button>
            <Button variant="danger" onClick={() => setConfirm(true)} disabled={pending}>
              <Trash2 size={15} /> {m.onaylaVeSil}
            </Button>
          </>
        )}
      </div>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          decide("approve");
        }}
        pending={pending}
        confirmLabel={m.sil}
        title={m.sayaciSilinsinMi(card.name)}
        description={m.sayacKaraokeGecmisindenDoluluktan}
      />
    </article>
  );
}
