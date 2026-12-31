import { Printer } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { EtiketListesi } from "@/components/magaza/etiket-listesi";
import { PageHeader } from "@/components/panel/page-header";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { hasFeature } from "@/lib/branch-features";
import { etiketMetinleri } from "@/lib/perakende/etiket-metin";
import { MAGAZA_ETIKET_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { selectedBranchRow } from "@/server/branch-scope";
import { hazirBaslik } from "@/server/dil";
import { etiketSayfaBasligi } from "@/server/magaza-basligi";

import { UrunKapali, urunKapisi } from "../urunler/ortak";

/** Sekme başlığı şubenin dilinde ("Labels" / "Etiketler") */
export async function generateMetadata(): Promise<Metadata> {
  return hazirBaslik(await etiketSayfaBasligi(await selectedBranchRow().catch(() => null)));
}

/**
 * Etiketler (KP-52; docs/PERAKENDE-KATALOG.md §9.10): ürünü okut ya da adıyla bul, kaç etiket basılacağını yaz, A4 kâğıda ya da
 * etiket yazıcısının rulosuna bas. Kapı Ürünler'inki (`katalog.yonet`: yönetici ve müdür), şubede etiket özelliği açık olmalı
 */
export default function EtiketlerPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={5} />}>
      <Icerik />
    </Suspense>
  );
}

async function Icerik() {
  const k = await urunKapisi("katalog.yonet");
  if (!k.acik)
    return (
      <>
        <PageHeader title={etiketMetinleri(k.dil).sayfa.baslik} path={MAGAZA_ETIKET_YOLU} role={k.me.role} dil={k.dil} />
        <UrunKapali dil={k.dil} neden={k.neden} baslik={etiketMetinleri(k.dil).sayfa.baslik} />
      </>
    );
  const m = etiketMetinleri(k.b.dil).sayfa;
  const acik = hasFeature(k.sube, "etiket");
  return (
    <DilKoku dil={k.b.dil} saatDilimi={k.b.saatDilimi}>
      <div lang={k.b.dil} className="max-w-2xl">
        <PageHeader title={m.baslik} path={MAGAZA_ETIKET_YOLU} role={k.me.role} dil={k.b.dil} description={acik ? m.aciklama : undefined} />
        {acik ? <EtiketListesi key={`${k.sube.id}:${k.me.id}`} subeId={k.sube.id} kisiId={k.me.id} b={k.b} okuyucu={k.okuyucu} /> : <EmptyState icon={<Printer size={22} aria-hidden="true" />} title={m.baslik} description={m.kapali} />}
      </div>
    </DilKoku>
  );
}
