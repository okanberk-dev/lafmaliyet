import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { DepoBolumleri } from "@/components/magaza/depo-bolumleri";
import { PageHeader } from "@/components/panel/page-header";
import { PageSkeleton } from "@/components/ui/misc";
import { magazaBolumleriMetinleri } from "@/lib/perakende/magaza-bolumleri-metin";
import { MAGAZA_BOLUMLER_YOLU, MAGAZA_SAYIM_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import { saatDilimiOf } from "@/lib/perakende/urun-ekrani";
import { selectedBranchRow } from "@/server/branch-scope";
import { hazirBaslik } from "@/server/dil";
import { magazaBolumleriSayfaBasligi } from "@/server/magaza-basligi";
import { magazaBolumleriniListele } from "@/server/perakende/yer-bolumleri";

import { MagazaKapali, magazaKapisi, stokKisisiOf } from "../sayim/kapi";

/** Sekme başlığı şubenin dilinde ("Shop sections" / "Mağazanın bölümleri") */
export async function generateMetadata(): Promise<Metadata> {
  return hazirBaslik(await magazaBolumleriSayfaBasligi(await selectedBranchRow().catch(() => null)));
}

/**
 * Mağaza'nın bölümleri (docs/MAGAZA-STOK.md › Mağaza'nın bölümleri): ekle, adını değiştir, arşivle, say. Sayım listesinden ve
 * Sayım aç formundan açılır (menüde ve palette yok). Kapı `stok.onay`; İç depolar özelliği gerekmez
 */
export default function MagazaBolumleriPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <Icerik />
    </Suspense>
  );
}

async function Icerik() {
  const k = await magazaKapisi("stok.onay");
  const m = magazaBolumleriMetinleri(k.dil);
  if (!k.acik)
    return (
      <>
        <PageHeader title={m.baslik} path={MAGAZA_BOLUMLER_YOLU} role={k.me.role} dil={k.dil} />
        <MagazaKapali dil={k.dil} neden={k.neden} baslik={m.baslik} />
      </>
    );
  const veri = await magazaBolumleriniListele(stokKisisiOf(k.me), k.sube.id, { yerel: k.yerel, saatDilimi: saatDilimiOf(k.sube.country), dil: k.dil });
  return (
    <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
      <div lang={k.dil} className="flex flex-col gap-4">
        <div>
          <Link href={MAGAZA_SAYIM_YOLU} className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-ink-mute hover:text-ink" data-geri="">
            <ChevronLeft size={16} aria-hidden="true" />
            {sayimMetinleri(k.dil).baslik}
          </Link>
          <PageHeader title={m.baslik} path={MAGAZA_BOLUMLER_YOLU} role={k.me.role} dil={k.dil} description={`${k.sube.name} · ${m.aciklama}`} />
        </div>
        <DepoBolumleri sube={k.sube.id} dil={k.dil} okuyucu={k.okuyucu} veri={{ depo: { id: null, arsiv: false }, bolumsuz: null, ...veri }} />
      </div>
    </DilKoku>
  );
}
