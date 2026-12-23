import { Undo2 } from "lucide-react";

import { Card, CardHeader } from "@/components/ui/card";
import type { PosIadeler } from "@/lib/asilpos/day";
import { IADE_DOCS_SHOWN, iadeDocsMore, iadeDocView, iadeSummaryRows, iadeVar, iadeKartiAciklamasi } from "@/lib/asilpos/iadeler";
import type { ParaBicimi } from "@/lib/format";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { kasaFormMetin } from "./form-metin";

/**
 * Kasa raporu ekranında AsilPOS gününün önceki gün iadeleri (KP-17a, mağaza kasası; src/lib/asilpos/iadeler.ts): belge
 * sayısı ve toplamı, ödeme yolu başına, KDV, net ciro (satış − iade) ve belge belge (no, asıl fişin günü ve Z no'su, tutar,
 * neden, süre dışı, satırlar). Günün Z'sine girmez; Gelir-gider'de yalnız cirosu kasadan gelen ayda düşülür (açıklama
 * `IADE_KARTI_ACIKLAMASI`); nakdi "Gün içinde çıkan"dadır. İade yoksa (kafe) kart yok. Sunucu bileşeni.
 */
export function IadeCard({ iadeler, zTotal, para }: { iadeler: PosIadeler | null | undefined; zTotal: number; para: ParaBicimi }) {
  const dil = useDil();
  const m = useMetin(kasaFormMetin);
  if (!iadeVar(iadeler)) return null;
  const docs = iadeler.docs.slice(0, IADE_DOCS_SHOWN).map((d, i) => iadeDocView(d, para, i, dil));
  const more = iadeDocsMore(iadeler);
  return (
    <Card>
      <CardHeader icon={<Undo2 />} title={m.iadeCard.oncekiGunIadeleri} description={iadeKartiAciklamasi(dil)} />
      <div className="space-y-3 px-5 pb-5 text-sm">
        <ul className="divide-y divide-line" aria-label={m.iadeCard.iadelerinOzeti}>
          {iadeSummaryRows(iadeler, zTotal, para, dil).map(([label, value]) => (
            <li key={label} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-1.5">
              <span className="min-w-0 break-words text-ink">{label}</span>
              <span className="min-w-0 break-words text-right text-ink tabular">{value}</span>
            </li>
          ))}
        </ul>
        {docs.length ? (
          <section aria-label={m.iadeCard.iadeBelgeleri}>
            <h3 className="text-xs font-medium text-ink-mute">{m.iadeCard.iadeBelgeleri}</h3>
            <ul className="divide-y divide-line">
              {docs.map((d) => (
                <li key={d.key} className="py-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                    <span className="min-w-0 break-words font-medium text-ink">{d.title}</span>
                    <span className="shrink-0 text-right text-ink tabular">{d.amount}</span>
                  </div>
                  {d.detail ? <p className="break-words text-[13px] leading-5 text-ink-soft">{d.detail}</p> : null}
                </li>
              ))}
              {more > 0 ? <li className="py-1.5 text-ink-mute">{m.iadeCard.iadeBelgesiDaha(more)}</li> : null}
            </ul>
          </section>
        ) : null}
      </div>
    </Card>
  );
}
