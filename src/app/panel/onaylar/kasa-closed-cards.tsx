"use client";

import { Check, ExternalLink, Info, X } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useMetin, useDil } from "@/components/dil/dil-saglayici";
import { useIsYeri } from "@/components/panel/is-yeri";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { kasaIc } from "@/lib/asilpos/kasa-adi";
import { stampTR } from "@/lib/cash-report";
import { closedEvidenceText } from "@/lib/closed-days";
import { onayKasaMetin } from "@/lib/onaylar-kasa-metin";
import { genitive } from "@/lib/recipe-change";
import { longDateTR } from "@/lib/reminders";
import { reviewClosedDay } from "@/server/actions/closed-days";
import type { ClosedDayCard } from "@/server/closed-days";

import { BranchBadge, kasaDayHref } from "./branch-badge";

/*
 * Onaylar › Kasa: "Kafe kapalıydı" bildirimi (yalnız yönetici; docs/KASA-RAPORU.md › Kafe kapalıydı). Kanıt canlı
 * sayılır: panelde iz (kırmızı: onay kapalı), Z no ve açılış sürekliliği, sitenin sipariş sayıları (ayrı bir Suspense,
 * `site`). Üst üste günler birlikte söylenir. Not bütün personele görünür; tutar yazılmaz.
 */

export function ClosedDayItem({ card, site }: { card: ClosedDayCard; site?: ReactNode }) {
  const dil = useDil();
  const m = useMetin(onayKasaMetin);
  // Bakılan kayıtlar arasında mağazada zayi ve karaoke anılmaz (docs/DIL.md › Mağazanın sözü)
  const kafe = useIsYeri() === "kafe";
  const [note, setNote] = useState("");
  const [pending, start] = useActionTransition();
  const lines = closedEvidenceText(card.evidence, dil);
  const red = lines.red.length > 0;
  const who = genitive(card.requestedByName, dil);

  function decide(decision: "approve" | "reject") {
    start(async () => {
      const res = await reviewClosedDay({ id: card.id, seenVersion: card.version, decision, note: note.trim() || null });
      if (!res.ok) return void toast.error(res.error, { duration: 10_000 });
      toast.success(decision === "approve" ? m.kapaliGunOnaylandi : m.bildirimiReddedildi(who), {
        description: decision === "approve" ? m.icinEksikRaporVe(longDateTR(card.date, dil)) : m.personelRaporuGirecek,
      });
    });
  }

  return (
    <article id={`istek-${card.id}`} className="scroll-mt-24 space-y-3 px-5 py-4">
      <div className="space-y-1">
        <h3 className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ink">
          <span className="min-w-0 break-words">{m.kapaliGun(longDateTR(card.date, dil))}</span>
          <Badge tone="gray">{m.kapaliGun2}</Badge>
          <BranchBadge branch={card.branch} />
          {card.run ? <Badge tone="amber">{m.gunUstUsteKapali(card.run.days)}</Badge> : null}
        </h3>
        <p className="text-[13px] text-ink-mute tabular">
          {card.requestedByName} · {stampTR(card.createdAt, dil)}
        </p>
        {/* dil-sabit: kişinin yazdığı açıklama */}
        {card.reason ? <p className="text-sm break-words text-ink-soft">{m.neden(card.reason)}</p> : null}
      </div>
      <section aria-label={m.kanit} className="space-y-1.5 rounded-card bg-panel px-3 py-2.5 text-[13px] leading-5">
        <p className="font-medium text-ink">{m.oGunPanelde}</p>
        {lines.red.length || lines.warn.length || lines.info.length ? (
          <ul className="space-y-1">
            {lines.red.map((x) => (
              <li key={x}>
                <Notice tone="bad" size="line" title={x} />
              </li>
            ))}
            {lines.warn.map((x) => (
              <li key={x}>
                <Notice tone="warn" size="line" title={x} />
              </li>
            ))}
            {lines.info.map((x) => (
              <li key={x} className="flex items-start gap-1.5 text-ink-soft">
                <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">{x}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-ink-soft">{kafe ? m.kasaRaporuKasadanCikan : m.kasaRaporuKasadanCikanMagaza}</p>
        )}
        {site}
        <Link href={kasaDayHref(card)} className="inline-flex items-center gap-1 font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink pointer-coarse:py-2.5">
          <ExternalLink size={14} aria-hidden="true" /> {m.gunuAc}
        </Link>
      </section>
      <p className="text-[13px] leading-5 text-ink-mute">{m.onaylamadanOnceOGunun(kasaIc(card.kasa, dil))}</p>
      <Field label={m.notButunPersoneleGorunur} htmlFor={`not-${card.id}`}>
        <Textarea id={`not-${card.id}`} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={300} />
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={() => decide("reject")} disabled={pending}>
          <X size={15} /> {m.reddet}
        </Button>
        <Button onClick={() => decide("approve")} disabled={pending || red}>
          <Check size={15} /> {m.onayla}
        </Button>
      </div>
      {red ? <p className="text-right text-[13px] text-bad">{m.oGunKayitVar}</p> : null}
    </article>
  );
}
