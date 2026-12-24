import { Fragment } from "react";

import type { BolumPayi } from "@/lib/perakende/depo-bolumu";
import { bolumPayiAdi, DEPO_BOLUMU_METINLERI } from "@/lib/perakende/depo-bolumu-metin";
import { miktarMetni } from "@/lib/perakende/urun-ekrani";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";

/*
 * Deponun miktarının bölümlere dağılımı (docs/MAGAZA-STOK.md › Depo bölümleri): "Raf A1 8, Bölümsüz 4". Eksi Bölümsüz kırmızıdır
 * ve gizlenmez: payların toplamı her zaman deponun miktarıdır. Saf, durum yok
 */

export function BolumPaylari({ paylar, dil, yerel }: { paylar: readonly BolumPayi[]; dil: SubeDili; yerel: string }) {
  const m = DEPO_BOLUMU_METINLERI(dil);
  return (
    <span data-bolum-paylari="">
      {paylar.map((p, i) => (
        <Fragment key={p.id ?? "yok"}>
          {i ? ", " : ""}
          <span className={cn(p.miktar < 0 && "font-medium text-bad")} data-bolum={p.id ?? "yok"} data-miktar={p.miktar}>
            {bolumPayiAdi(p, m)} {miktarMetni(p.miktar, yerel)}
          </span>
        </Fragment>
      ))}
    </span>
  );
}

/** Bölümsüz eksiyse tek satır açıklama ve çözümü */
export function EksiBolumsuzNotu({ paylar, dil }: { paylar: readonly BolumPayi[]; dil: SubeDili }) {
  if (!paylar.some((p) => p.id === null && p.miktar < 0)) return null;
  return (
    <span className="block text-xs text-bad" data-bolumsuz-eksi="">
      {DEPO_BOLUMU_METINLERI(dil).eksi}
    </span>
  );
}
