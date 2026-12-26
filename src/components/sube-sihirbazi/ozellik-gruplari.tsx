"use client";

import type { ReactNode } from "react";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { Badge } from "@/components/ui/badge";
import { ozellikMetin } from "@/lib/ozellik-metin";
import type { OzellikGrubu } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";

/*
 * Perakende özelliklerinin konu grubu (src/lib/sube-tipi.ts OZELLIK_GRUPLARI): şube açma sihirbazının Özellikler adımı ve
 * Şube ayarları › Özellikler kartı aynı bölümü kullanır. Küçük başlık, gruptaki açık sayısı, altında anahtarlar. Kafe
 * şubesi gruplanmaz (iki ekran da bugünkü düz listeyi gösterir). Metin okuyanın dilinde (docs/DIL.md); Yönetim konsolunda
 * (dil sağlayıcısı yok) Türkçe.
 */

/** Bir grubun bölümü: başlık ve açık sayısı, altında grubun anahtarları (`listClassName` ızgarayı ya da sütunu kurar) */
export function OzellikGrubuBolumu({
  grup,
  acik,
  idOnEki,
  listClassName,
  children,
}: {
  grup: OzellikGrubu;
  /** Gruptaki açık özellik sayısı */
  acik: number;
  /** Başlığın kimliğinin ön eki (aynı sayfada iki liste olursa çakışmasın) */
  idOnEki: string;
  listClassName?: string;
  children: ReactNode;
}) {
  const dil = useDil();
  const m = useMetin(ozellikMetin);
  const baslik = `${idOnEki}-${grup.id}`;
  return (
    <section aria-labelledby={baslik} className="space-y-2">
      <h3 id={baslik} className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-ink">
        {grup.ad[dil]}
        <Badge tone="gray">{m.grupAcik(acik)}</Badge>
      </h3>
      <div className={cn(listClassName)}>{children}</div>
    </section>
  );
}

/** Anahtarın başlığı: bugün çalışan özellikte adın yanında "Bugün çalışıyor" rozeti (öteki kasaya eklenince açılır) */
export function OzellikAdi({ ad, calisiyor }: { ad: string; calisiyor: boolean }) {
  const m = useMetin(ozellikMetin);
  if (!calisiyor) return ad;
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span>{ad}</span>
      <Badge tone="blue">{m.bugunCalisiyor}</Badge>
    </span>
  );
}
