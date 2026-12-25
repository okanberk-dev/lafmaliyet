import { AlertTriangle } from "lucide-react";
import Link from "next/link";

import { MAGAZA_SAYIM_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { sayilmayanSatirMetni } from "@/lib/perakende/sayilmayan-satir-metin";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import { sayiYaz } from "@/lib/perakende/sayim-onay-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import type { UnutulanOkutma } from "@/lib/perakende/sayilmayan-satir";

/**
 * Yalnız iptal edilen ya da geri çekilen sayımda okutulmuş ürünler (docs/MAGAZA-STOK.md › Unutulan okutma): o sayımın sayfasında
 * (`burada`) ve sonraki tam sayımın onay kartında. Yalnız bilgi: onayı durdurmaz, karar önermez
 */
export function UnutulanOkutmalar({ veri, dil, burada = false }: { veri: UnutulanOkutma; dil: SubeDili; burada?: boolean }) {
  const m = sayilmayanSatirMetni(dil).unutulan;
  const geriCekilen = veri.kaynaklar.some((x) => x.geriCekildi);
  const urun = burada ? m.burada.urun(veri.urun, veri.adet) : m.onayda.urun(veri.urun, veri.adet, geriCekilen);
  const yalnizBarkod = burada ? m.burada.yalnizBarkod(veri.bilinmeyen) : m.onayda.yalnizBarkod(veri.bilinmeyen, geriCekilen);
  const fazla = veri.urun - veri.satirlar.length;
  return (
    <section className="flex flex-col gap-1.5 rounded-card bg-warn-soft px-4 py-3 text-sm text-ink" data-unutulan="">
      <h3 className="flex items-start gap-2 font-semibold">
        <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        {m.baslik}
      </h3>
      <p>{veri.urun ? [urun, veri.bilinmeyen ? m.barkod(veri.bilinmeyen) : null].filter(Boolean).join(" ") : yalnizBarkod}</p>
      {veri.urun ? (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center font-medium underline underline-offset-2">{m.goster}</summary>
          <ul className="divide-y divide-line">
            {veri.satirlar.map((x) => (
              <li key={x.urunId} className="flex items-start gap-3 py-2" data-unutulan-urun={x.urunId}>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <span className="block font-medium">{x.ad}</span>
                  <span className="block text-xs text-ink-soft">{[x.nitelik, x.barkod].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums">{sayiYaz(x.adet, dil)}</span>
              </li>
            ))}
          </ul>
          {fazla > 0 ? <p className="py-2">{m.fazla(fazla)}</p> : null}
        </details>
      ) : null}
      {burada ? null : (
        <p className="flex flex-wrap gap-x-4">
          {veri.kaynaklar.map((x) => (
            <Link key={x.id} href={`${MAGAZA_SAYIM_YOLU}/${x.id}`} className="inline-flex min-h-11 items-center font-medium text-accent-ink underline underline-offset-2" data-unutulan-sayim={x.id}>
              {sayimMetinleri(dil).belgeAdi(x.id)}
            </Link>
          ))}
        </p>
      )}
    </section>
  );
}
