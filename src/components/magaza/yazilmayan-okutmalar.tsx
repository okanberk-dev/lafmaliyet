import { AlertTriangle } from "lucide-react";

import { cihazEtiketi } from "@/lib/perakende/sayim-onay";
import { onayMetinleri } from "@/lib/perakende/sayim-onay-metin";
import type { BelgeTuru } from "@/lib/perakende/stok-belgesi";
import type { SubeDili } from "@/lib/sube-tipi";
import type { YazilmayanCihazSatiri } from "@/server/perakende/stok-belgesi";

import { Zaman } from "./zaman";

/**
 * Belge kapandıktan sonra gelip yazılmayan okutmalar, cihaz başına (yalnız yetkilinin sayfasında; docs/MAGAZA-STOK.md ›
 * Yazılmayan okutmalar): barkod, ürün ve toplam adet; ne yapılacağı belgenin türüne göre. Panele gelenlerin hepsi yazılır,
 * liste kesilmez; kasanın hiç yollamadığı okutma burada olamaz (`devamiOlabilir`). Kayıt yoksa hiçbir şey çizmez
 */
export function YazilmayanOkutmalar({ cihazlar, tur, dil, yerel }: { cihazlar: readonly YazilmayanCihazSatiri[]; tur: BelgeTuru; dil: SubeDili; yerel: string }) {
  if (!cihazlar.length) return null;
  const om = onayMetinleri(dil);
  const m = om.yazilmayan;
  const sayi = (n: number) => n.toLocaleString(dil === "en" ? "en-GB" : "tr-TR");
  return (
    <section className="flex flex-col gap-2" data-yazilmayan-okutmalar="">
      <h2 className="flex items-start gap-2 text-base font-semibold text-ink">
        <AlertTriangle size={18} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
        {m.baslik}
      </h2>
      <p className="text-sm text-ink-mute">
        {m.aciklama} {m.yapilacak[tur]}
        {cihazlar.some((c) => c.satirlar.some((x) => x.adet < 0)) ? ` ${m.eksi}` : ""}
      </p>
      {cihazlar.map((c) => (
        <div key={c.cihaz} className="overflow-hidden rounded-card bg-surface ring-1 ring-line" data-yazilmayan-cihaz="">
          <p className="border-b border-line px-4 py-2 text-xs [overflow-wrap:anywhere] text-ink-mute">
            <span className="font-medium text-ink">{cihazEtiketi(c, om.kasa, om.telefon, om.dosya)}</span> · {m.kalem(c.satirlar.length)} · <Zaman iso={c.an} yerel={yerel} />
          </p>
          {c.devamiOlabilir ? (
            <p className="border-b border-line px-4 py-2 text-sm text-ink" data-yazilmayan-devami="">
              {m.kasaDevami}
            </p>
          ) : null}
          <ul className="divide-y divide-line">
            {c.satirlar.map((x, i) => (
              <li key={`${x.barkod ?? ""}:${i}`} className="flex items-start gap-3 px-4 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block [overflow-wrap:anywhere] text-ink">{x.ad ?? m.taninmayan}</span>
                  <span className="block font-mono text-xs [overflow-wrap:anywhere] text-ink-mute">{x.barkod ?? m.barkodsuz}</span>
                  {x.adet < 0 ? <span className="block text-xs text-warn">{m.geriAlma}</span> : null}
                </span>
                <span className="shrink-0 font-semibold text-ink tabular-nums">{sayi(x.adet)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
