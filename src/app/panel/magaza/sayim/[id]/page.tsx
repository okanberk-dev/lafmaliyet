import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { SayimEkrani } from "@/components/magaza/sayim-ekrani";
import { Zaman } from "@/components/magaza/zaman";
import { PageHeader } from "@/components/panel/page-header";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { MAGAZA_SAYIM_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { sayimMetinleri, sayimSayfaBasligi } from "@/lib/perakende/sayim-metin";
import { sayimBasligi, type SayimBasligi } from "@/server/perakende/stok-belgesi";
import { UserError } from "@/server/user-error";
import { selectedBranchRow } from "@/server/branch-scope";

import { MagazaKapali, magazaKapisi, stokKisisiOf } from "../kapi";

/** Sekme başlığı şubenin dilinde ("Count #7" / "Sayım #7") */
export async function generateMetadata({ params }: PageProps<"/panel/magaza/sayim/[id]">): Promise<Metadata> {
  const [{ id }, sube] = await Promise.all([params, selectedBranchRow().catch(() => null)]);
  return { title: sayimSayfaBasligi(sube, id) };
}

/**
 * Sayım ekranı (KP-48a): okutma kutusu, son okutmalar, ürün başına sayılan, elle adet, son okutmayı geri alma, bölüm etiketi,
 * ilerleme ve bekleyen kuyruk. Sayfanın verisi yalnız başlık (kör sayım: sayfa ve RSC yükünde beklenen ve fark yok); sayılanlar
 * ve sözlük uçlardan gelir (src/app/api/magaza/sayim). Başka şubenin belgesi "bulunamadı"
 */
export default function SayimPage({ params }: PageProps<"/panel/magaza/sayim/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton rows={8} />}>
      <Icerik params={params} />
    </Suspense>
  );
}

async function Icerik({ params }: { params: Promise<{ id: string }> }) {
  const [k, { id }] = await Promise.all([magazaKapisi(), params]);
  const m = sayimMetinleri(k.dil);
  if (!k.acik)
    return (
      <>
        <PageHeader title={m.baslik} path={MAGAZA_SAYIM_YOLU} role={k.me.role} />
        <MagazaKapali dil={k.dil} neden={k.neden} />
      </>
    );
  let belge: SayimBasligi;
  try {
    belge = await sayimBasligi(stokKisisiOf(k.me), /^\d{1,10}$/.test(id) ? Number(id) : 0, k.sube.id);
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    return (
      <div lang={k.dil}>
        <Geri href={MAGAZA_SAYIM_YOLU} metin={m.sayimlar} />
        <EmptyState title={m.belgeYok} />
      </div>
    );
  }
  const alt = [belge.kapsam === "bolum" ? `${m.bolum}: ${belge.kategoriler.join(", ")}` : m.tam, belge.acilis ? m.acilis : null, belge.acan ? m.acan(belge.acan) : null].filter(Boolean).join(" · ");
  return (
    <div lang={k.dil}>
      <Geri href={MAGAZA_SAYIM_YOLU} metin={m.sayimlar} />
      <PageHeader
        title={m.belgeAdi(belge.id)}
        path={MAGAZA_SAYIM_YOLU}
        role={k.me.role}
        description={alt}
        meta={
          <>
            {m.durum[belge.durum]} · {m.acildi} <Zaman iso={belge.acildi} yerel={k.yerel} />
          </>
        }
      />
      <SayimEkrani
        sube={k.sube.id}
        kisiId={k.me.id}
        dil={k.dil}
        okuyucu={k.okuyucu}
        belge={{ id: belge.id, durum: belge.durum, kapsam: belge.kapsam, kategoriler: belge.kategoriler, acilis: belge.acilis, okutmayaAcik: belge.okutmayaAcik }}
      />
    </div>
  );
}

function Geri({ href, metin }: { href: string; metin: string }) {
  return (
    <Link href={href} className="-ml-2 mb-2 inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-sm text-ink-mute hover:text-ink">
      <ChevronLeft size={16} aria-hidden="true" />
      {metin}
    </Link>
  );
}
