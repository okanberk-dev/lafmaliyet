import { ChevronRight, ScanBarcode } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { TelefondakiKuyruklar } from "@/components/magaza/telefondaki-kuyruklar";
import { Zaman } from "@/components/magaza/zaman";
import { PageHeader } from "@/components/panel/page-header";
import { Badge, type Tone } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { MAGAZA_SAYIM_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { sayimMetinleri, sayimSayfaBasligi } from "@/lib/perakende/sayim-metin";
import { ACIK_SAYIM_DURUMLARI, type BelgeDurumu } from "@/lib/perakende/stok-belgesi";
import { belgeleriListele } from "@/server/perakende/stok-belgesi";
import { selectedBranchRow } from "@/server/branch-scope";

import { MagazaKapali, magazaKapisi, stokKisisiOf } from "./kapi";

/** Sekme başlığı şubenin dilinde (İngilizce mağazada "Stock count") */
export async function generateMetadata(): Promise<Metadata> {
  return { title: sayimSayfaBasligi(await selectedBranchRow().catch(() => null), "liste") };
}

const DURUM_TONU: Record<BelgeDurumu, Tone> = {
  sayiliyor: "orange",
  taslak: "gray",
  kasada: "blue",
  incelemede: "amber",
  onaylandi: "green",
  uygulandi: "green",
  iptal: "gray",
  geri_cekildi: "gray",
};

/**
 * Mağazanın sayımları (KP-48a): durum, tür, açan, açılış anı ve sayılan ürün sayısı; "Sayım aç" (açık sayım varsa "Sayıma
 * devam"). Bitirme, onay, iptal ve geri çekme KP-48b'nin işi: liste yalnız durumu gösterir, eylem düğmesi yok
 */
export default function MagazaSayimlariPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <Icerik />
    </Suspense>
  );
}

async function Icerik() {
  const k = await magazaKapisi();
  const m = sayimMetinleri(k.dil);
  if (!k.acik)
    return (
      <>
        <PageHeader title={m.baslik} path={MAGAZA_SAYIM_YOLU} role={k.me.role} />
        <MagazaKapali dil={k.dil} neden={k.neden} />
      </>
    );
  const { belgeler } = await belgeleriListele(stokKisisiOf(k.me), k.sube.id, { tur: "sayim", sayfaBoyu: 50 });
  const acik = belgeler.find((b) => (ACIK_SAYIM_DURUMLARI as readonly string[]).includes(b.durum));
  const eylem = acik ? (
    <ButtonLink href={`${MAGAZA_SAYIM_YOLU}/${acik.id}`} variant="primary" size="lg">
      <ScanBarcode size={18} aria-hidden="true" />
      {m.sayimaDevam}
    </ButtonLink>
  ) : (
    <ButtonLink href={`${MAGAZA_SAYIM_YOLU}/yeni`} variant="primary" size="lg">
      <ScanBarcode size={18} aria-hidden="true" />
      {m.sayimAc}
    </ButtonLink>
  );
  return (
    <div lang={k.dil}>
      <PageHeader title={m.baslik} path={MAGAZA_SAYIM_YOLU} role={k.me.role} description={`${k.sube.name} · ${m.listeAciklama}`} actions={eylem} />
      <TelefondakiKuyruklar kisiId={k.me.id} sube={k.sube.id} dil={k.dil} className="mb-4" />
      {belgeler.length === 0 ? (
        <EmptyState icon={<ScanBarcode size={22} aria-hidden="true" />} title={m.bos} description={m.bosAciklama} />
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-surface ring-1 ring-line" data-sayim-listesi="">
          {belgeler.map((b) => (
            <li key={b.id}>
              <Link
                href={`${MAGAZA_SAYIM_YOLU}/${b.id}`}
                className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-sunken focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium text-ink">{m.belgeAdi(b.id)}</span>
                    <Badge tone={DURUM_TONU[b.durum]}>{m.durum[b.durum]}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-ink-mute">
                    {b.kapsam === "bolum" ? m.bolum : m.tam}
                    {b.acilis ? ` · ${m.acilis}` : ""}
                    {b.acan ? ` · ${m.acan(b.acan)}` : ""}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-mute">
                    <Zaman iso={b.acildi} yerel={k.yerel} /> · {m.sayilanUrun(b.urun)}
                  </p>
                </div>
                <ChevronRight size={18} className="shrink-0 text-ink-mute" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
