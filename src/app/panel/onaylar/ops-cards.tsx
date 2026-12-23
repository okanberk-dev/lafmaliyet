"use client";

import { Check, ExternalLink, Gift, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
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
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { onayMetin } from "@/lib/onaylar-metin";
import { genitive } from "@/lib/recipe-change";
import { wasteKindLabel, wasteReasonText } from "@/lib/waste";
import { reviewWasteRequest } from "@/server/actions/waste-requests";
import type { LateWasteCard, WasteDeleteCard, WasteRequestCard } from "@/server/data/waste-requests";

import { BranchBadge, branchDayHref } from "./branch-badge";

/*
 * Onaylar › Zayi ve ikram (yönetici ve müdür; docs/ZAYI-IKRAM.md › Geç kayıt ve silme isteği). Geç kayıtta kalem ve
 * gün, neden ve not, isteyen, malzeme maliyeti (bugünkü fiyatlarla; yalnız yöneticinin kartında, müdürün kartında
 * `cost` yok: docs/ROLLER.md › Müdür), ikramda menü değeri ve bağlam: o gün aynı kalemden kayıt, aynı gün ve kalem
 * için başka bekleyen istek, ikramda Z ödenmez karşılaştırması, kasa raporu, ayın sayımı. Silmede önce kaydı kimin ne
 * zaman girdiği, sonra isteyen ve neden; kayıt kasa e-postasına girdiyse uyarı, kayıt yoksa tek düğme "Kapat". Not
 * personele görünür (tutar yazılmaz). Bağlam isteğin şubesinden; birden çok kasa açıkken kart şubeyi adıyla yazar,
 * "Günü aç" o şubenin gününü açar (`?sube=`; denetim 21 Kasım #28).
 */

export function WasteRequestCards({ cards }: { cards: WasteRequestCard[] }) {
  const m = useMetin(onayMetin);
  return (
    <Card>
      <CardHeader
        icon={<Gift />}
        title={m.zayiVeIkram}
        description={m.personelinGecKayitVe}
      />
      <div className="divide-y divide-line border-t border-line">
        {cards.map((c) => (c.kind === "zayi-gec" ? <LateWasteItem key={c.id} card={c} /> : <WasteDeleteItem key={c.id} card={c} />))}
      </div>
    </Card>
  );
}

function Head({ title, badges, by, waited, createdAt }: { title: string; badges: ReactNode; by: string; waited: string; createdAt: string }) {
  const dil = useDil();
  const m = useMetin(onayMetin);
  return (
    <div className="space-y-1">
      <h3 className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ink">
        <span className="min-w-0 break-words">{title}</span>
        {badges}
      </h3>
      <p className="text-[13px] text-ink-mute tabular">
        {m.istediBekliyor(by, stampTR(createdAt, dil), waited)}
      </p>
    </div>
  );
}

function NoteField({ id, note, setNote }: { id: number; note: string; setNote: (v: string) => void }) {
  const m = useMetin(onayMetin);
  return (
    <Field label={m.notIstegeBagliPersonele} htmlFor={`zayi-not-${id}`}>
      <Textarea id={`zayi-not-${id}`} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={300} />
    </Field>
  );
}

function useDecide(card: { id: number; version: number; requestedByName: string }) {
  const dil = useDil();
  const [note, setNote] = useState("");
  const [pending, start] = useActionTransition();
  const who = genitive(card.requestedByName, dil);
  function decide(decision: "approve" | "reject", done: (status: "approved" | "rejected" | "gone") => string) {
    start(async () => {
      const res = await reviewWasteRequest({ id: card.id, seenVersion: card.version, decision, note: note.trim() || null });
      if (!res.ok) return void toast.error(res.error, { duration: 10_000 });
      toast.success(done(res.data.status));
    });
  }
  return { note, setNote, pending, decide, who };
}

/** Geç kayıt isteği */
function LateWasteItem({ card }: { card: LateWasteCard }) {
  const dil = useDil();
  const m = useMetin(onayMetin);
  const { note, setNote, pending, decide, who } = useDecide(card);
  // Tutarlar isteğin şubesinin para biriminde
  const { money } = ortakBicim(dil).paraBicimi(card.birim);
  const p = card.p;
  const ikram = p.kind === "ikram";
  const z = card.report.offRevenue;
  return (
    <article id={`istek-${card.id}`} className="scroll-mt-24 space-y-3 px-5 py-4">
      <Head
        title={`${card.item} · ${card.dayLong}`}
        by={card.requestedByName}
        waited={card.waited}
        createdAt={card.createdAt}
        badges={
          <>
            <BranchBadge branch={card.branch} />
            <Badge tone={ikram ? "blue" : "red"}>{wasteKindLabel(p.kind, dil)}</Badge>
            <Badge tone="amber">{m.gecKayit}</Badge>
          </>
        }
      />
      <div className="space-y-0.5 text-sm text-ink-soft">
        {p.reason ? <p>{m.neden(wasteReasonText(p.reason, dil))}</p> : null}
        {p.note ? <p className="break-words">{m.not(p.note)}</p> : null}
        {card.message ? <p className="break-words">{m.aciklama(card.message)}</p> : null}
      </div>
      {/* Malzeme maliyeti yalnız yöneticinin kartında (müdürün kartında anahtar yok); menü değeri ikisinde */}
      {card.cost !== undefined ? (
        <p className="text-sm text-ink tabular">
          {m.malzemeMaliyetiKdvHaric(money(card.cost))}{card.menuValue !== null ? m.menuDegeri(money(card.menuValue)) : ""}
        </p>
      ) : card.menuValue !== null ? (
        <p className="text-sm text-ink tabular">{m.menuDegeri2(money(card.menuValue))}</p>
      ) : null}
      <section aria-label={m.oGun} className="space-y-1 rounded-card bg-panel px-3 py-2.5 text-[13px] leading-5">
        {card.sameDay.length ? (
          <p className="font-medium text-warn">
            {m.oGunAyniKalemden(card.sameDay.length, card.sameDay.join(", "))}
          </p>
        ) : (
          <p className="text-ink-soft">{m.oGunAyniKalemdenKayit}</p>
        )}
        {card.otherPending.length ? <p className="font-medium text-warn">{m.ayniGunVeKalem(card.otherPending.join(", "))}</p> : null}
        {card.asilposRefusal ? <p className="font-medium text-warn">{m.buIstegiReddedin(card.asilposRefusal)}</p> : null}
        {ikram && !card.asilposRefusal && z !== null && card.ikramRecorded !== null ? (
          card.ikramFromAsilpos ? (
            // AsilPOS'un gün sonu gelen gün: ödenmez tutarı ve liste AsilPOS'un; bu kayıt (hammadde ikramı) ikisini değiştirmez
            <p className="text-ink tabular">
              {m.zOdenmezAsilposUn(money(z), money(card.ikramRecorded))}
            </p>
          ) : (
            <p className="text-ink tabular">
              {m.zOdenmezKayitliIkram(money(z), money(card.ikramRecorded), money(card.ikramRecorded + (card.menuValue ?? 0)))}
            </p>
          )
        ) : null}
        <p className="text-ink-soft">{card.report.exists ? m.oGununKasaRaporu : m.oGununKasaRaporuYok}</p>
        {card.countDone ? <p className="font-medium text-warn">{card.countDone}</p> : null}
        <Link href={branchDayHref("/panel/zayi", card)} className="inline-flex items-center gap-1 font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink pointer-coarse:py-2.5">
          <ExternalLink size={14} aria-hidden="true" /> {m.gunuAc}
        </Link>
      </section>
      <NoteField id={card.id} note={note} setNote={setNote} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={() => decide("reject", () => m.istegiReddedildi(who))} disabled={pending}>
          <X size={15} /> {m.reddet}
        </Button>
        {card.asilposRefusal ? null : (
          <Button onClick={() => decide("approve", () => m.gununeEklendi(card.item, card.dayLong))} disabled={pending}>
            <Check size={15} /> {m.onaylaVeEkle}
          </Button>
        )}
      </div>
    </article>
  );
}

/** Silme isteği */
function WasteDeleteItem({ card }: { card: WasteDeleteCard }) {
  const dil = useDil();
  const m = useMetin(onayMetin);
  const { note, setNote, pending, decide, who } = useDecide(card);
  const [confirm, setConfirm] = useState(false);
  const e = card.entry;
  const done = (status: "approved" | "rejected" | "gone") => (status === "gone" ? m.istekKapandiKayitZaten : status === "approved" ? m.kayitSilindi : m.istegiReddedildi(who));
  return (
    <article id={`istek-${card.id}`} className="scroll-mt-24 space-y-3 px-5 py-4">
      <div className="space-y-1">
        <h3 className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ink">
          <span className="min-w-0 break-words">
            {card.item} · {card.dayLong}
          </span>
          <BranchBadge branch={card.branch} />
          <Badge tone={e.kind === "ikram" ? "blue" : "red"}>{wasteKindLabel(e.kind, dil)}</Badge>
          <Badge tone="red">{m.silme}</Badge>
        </h3>
        <p className="text-sm font-medium text-ink tabular">{card.enteredText}</p>
        <p className="text-[13px] text-ink-mute tabular">
          {m.istediBekliyor(card.requestedByName, stampTR(card.createdAt, dil), card.waited)}
        </p>
        {card.message ? <p className="text-sm break-words text-ink-soft">{m.neden(card.message)}</p> : null}
        {e.reason || e.note ? <p className="text-[13px] break-words text-ink-mute">{m.kayitta([e.reason && wasteReasonText(e.reason, dil), e.note].filter(Boolean).join(" · "))}</p> : null}
      </div>
      {card.gone ? <Notice tone="neutral" size="sm" title={m.kayitZatenSilinmis} /> : null}
      {card.inReportMail ? <Notice tone="warn" size="sm" title={m.buKayitOGunun} text={m.silinirseEPostadakiOzetle} /> : null}
      {!card.gone ? <NoteField id={card.id} note={note} setNote={setNote} /> : null}
      <div className="flex flex-wrap justify-end gap-2">
        {card.gone ? (
          <Button variant="secondary" onClick={() => decide("approve", done)} disabled={pending}>
            {m.kapat}
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={() => decide("reject", done)} disabled={pending}>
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
          decide("approve", done);
        }}
        pending={pending}
        confirmLabel={m.sil}
        title={m.kaydiSilinsinMi(card.item)}
        description={m.kayitSilinirStokTutarliligindan}
      />
    </article>
  );
}
