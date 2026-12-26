import { AlertTriangle, ChevronDown } from "lucide-react";
import Link from "next/link";

import { MAGAZA_SAYIM_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { sayilmayanSatirMetni } from "@/lib/perakende/sayilmayan-satir-metin";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import type { UnutulanOkutma } from "@/lib/perakende/sayilmayan-satir";

/**
 * İptal edilen ya da geri çekilen sayımda okutulup sonra aynı yerde sayılmayan ürünler (docs/MAGAZA-STOK.md › Unutulan okutma):
 * o sayımın sayfasında (`burada`) ve sonraki tam sayımın onay kartında. Yalnız bilgi: onayı durdurmaz, karar önermez
 */
export function UnutulanOkutmalar({ veri, dil, burada = false }: { veri: UnutulanOkutma; dil: SubeDili; burada?: boolean }) {
  const m = sayilmayanSatirMetni(dil).unutulan;
  const geriCekilen = veri.kaynaklar.some((x) => x.geriCekildi);
  const yer = veri.yer === undefined ? undefined : (veri.yer ?? sayimMetinleri(dil).magaza);
  const urunEki = { yer, deneme: veri.deneme?.urun };
  const barkodEki = { yer, deneme: veri.deneme?.barkod };
  const urun = burada ? m.burada.urun(veri.urun, veri.adet, urunEki) : m.onayda.urun(veri.urun, veri.adet, geriCekilen, urunEki);
  const barkod = burada ? m.burada.barkod(veri.bilinmeyen, barkodEki) : m.onayda.barkod(veri.bilinmeyen, geriCekilen, barkodEki);
  const yalnizBarkod = burada ? m.burada.yalnizBarkod(veri.bilinmeyen, barkodEki) : m.onayda.yalnizBarkod(veri.bilinmeyen, geriCekilen, barkodEki);
  const fazla = veri.urun - veri.satirlar.length;
  return (
    <section className="flex flex-col gap-1.5 rounded-card bg-warn-soft px-4 py-3 text-sm text-ink" data-unutulan="">
      <h3 className="flex items-start gap-2 font-semibold">
        <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        {m.baslik}
      </h3>
      <p>{veri.urun ? [urun, veri.bilinmeyen ? barkod : null].filter(Boolean).join(" ") : yalnizBarkod}</p>
      {veri.urun ? (
        <details className="group/unutulan">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 font-medium underline underline-offset-2 outline-none select-none [&::-webkit-details-marker]:hidden focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-accent/50">
            <span className="group-open/unutulan:hidden">{m.goster}</span>
            <span className="hidden group-open/unutulan:inline">{m.gizle}</span>
            <ChevronDown size={16} aria-hidden="true" className="shrink-0 motion-safe:transition-transform group-open/unutulan:rotate-180" />
          </summary>
          {/* Uzun liste kendi içinde kayar: karar ve Onayla aşağı itilmez */}
          <div className="max-h-[50vh] overflow-y-auto overscroll-contain rounded-card bg-surface px-3 outline-none focus-visible:ring-2 focus-visible:ring-accent/50" tabIndex={0} role="region" aria-label={m.baslik}>
            <ul className="divide-y divide-line">
              {veri.satirlar.map((x) => (
                <li key={x.urunId} className="flex items-start gap-3 py-2" data-unutulan-urun={x.urunId}>
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <span className="block font-medium">{x.ad}</span>
                    <span className="block text-xs text-ink-soft">{[x.nitelik, x.barkod].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">{m.adet(x.adet)}</span>
                </li>
              ))}
            </ul>
          </div>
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
