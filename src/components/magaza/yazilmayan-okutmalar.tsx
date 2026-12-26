import { AlertTriangle } from "lucide-react";

import { cihazEtiketi } from "@/lib/perakende/sayim-onay";
import { onayMetinleri } from "@/lib/perakende/sayim-onay-metin";
import type { BelgeDurumu, BelgeTuru } from "@/lib/perakende/stok-belgesi";
import { yazilmayanYolu } from "@/lib/perakende/yazilmayan-okutma";
import type { SubeDili } from "@/lib/sube-tipi";
import type { YazilmayanCihazSatiri } from "@/server/perakende/stok-belgesi";

import { Zaman } from "./zaman";

/**
 * Belge kapandıktan sonra gelip yazılmayan okutmalar, cihaz başına (yalnız yetkilinin sayfasında; docs/MAGAZA-STOK.md ›
 * Yazılmayan okutmalar): barkod, ürün ve toplam adet; ne yapılacağı belgenin türüne ve durumuna göre (`yazilmayanYolu`). Panele
 * gelenlerin hepsi yazılır, liste kesilmez; kasanın hiç yollamadığı okutma burada olamaz (`devamiOlabilir`). Yeniden açılmış
 * sayımın okutma ekranında liste katlıdır, okutma kutusunu aşağı itmez. Kayıt yoksa hiçbir şey çizmez
 */
export function YazilmayanOkutmalar({ cihazlar, tur, durum, dil, yerel }: { cihazlar: readonly YazilmayanCihazSatiri[]; tur: BelgeTuru; durum: BelgeDurumu; dil: SubeDili; yerel: string }) {
  if (!cihazlar.length) return null;
  const om = onayMetinleri(dil);
  const m = om.yazilmayan;
  const sayi = (n: number) => n.toLocaleString(dil === "en" ? "en-GB" : "tr-TR");
  const adetler = cihazlar.flatMap((c) => c.satirlar.map((x) => x.adet));
  const yol = yazilmayanYolu(m, tur, durum, adetler);
  const kartlar = cihazlar.map((c) => (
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
  ));
  return (
    <section className="flex flex-col gap-2" data-yazilmayan-okutmalar="">
      <h2 className="flex items-start gap-2 text-base font-semibold text-ink">
        <AlertTriangle size={18} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
        {m.baslik}
      </h2>
      <p className="text-sm text-ink-mute">{(durum === "sayiliyor" ? yol : [m.aciklama, ...yol]).join(" ")}</p>
      {durum === "sayiliyor" ? (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-ink-soft underline underline-offset-2">{m.goster(adetler.length)}</summary>
          <div className="flex flex-col gap-2">{kartlar}</div>
        </details>
      ) : (
        kartlar
      )}
    </section>
  );
}
