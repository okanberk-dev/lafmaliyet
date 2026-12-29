import type { ReactNode } from "react";

import { barkodDuzeltmeMetinleri } from "@/lib/perakende/barkod-duzeltme-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import type { DuzeltmeSatiri } from "@/server/perakende/barkod-duzeltme";

/**
 * Belgede düzeltilmiş barkodlar: okutmaların geçtiği ürün, ilk okutulan kod ya da ürün, adet ve düzelten (docs/MAGAZA-STOK.md › Barkodu
 * düzeltme). Okutma ekranı yanına geri alma düğmesini koyar (`eylem`); kapanmış belgede salt okunur
 */
export function DuzeltilenBarkodlar({ duzeltmeler, dil, eylem }: { duzeltmeler: readonly DuzeltmeSatiri[]; dil: SubeDili; eylem?: (d: DuzeltmeSatiri) => ReactNode }) {
  const m = barkodDuzeltmeMetinleri(dil).liste;
  if (!duzeltmeler.length) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-base font-semibold text-ink">{m.baslik}</h2>
      <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line" data-barkod-duzeltmeleri="">
        {duzeltmeler.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2" data-barkod-duzeltmesi={d.kod}>
            <span className="min-w-0 flex-1 basis-40 [overflow-wrap:anywhere]">
              <span className="block text-sm font-medium text-ink">{[d.urun, d.nitelik].filter(Boolean).join(" · ")}</span>
              <span className="block text-xs text-ink-mute tabular-nums">{d.kaynak ? m.urunSatiri(d.kaynak, d.adet, d.kisi) : m.satir(d.kod, d.adet, d.kisi)}</span>
            </span>
            {eylem?.(d)}
          </li>
        ))}
      </ul>
    </section>
  );
}
