import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { YeniUrunFormu } from "@/components/magaza/urun-formu";
import { PageHeader } from "@/components/panel/page-header";
import { PageSkeleton } from "@/components/ui/misc";
import { barkodYaz } from "@/lib/perakende/katalog";
import { MAGAZA_URUNLER_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { agacDuzlestir } from "@/lib/perakende/urun-ekrani";
import { urunMetinleri } from "@/lib/perakende/urun-metin";
import { selectedBranchRow } from "@/server/branch-scope";
import { magazaAzVarsayilani } from "@/server/perakende/az-kalan";
import { katalogAgaci, maliyetGorur } from "@/server/perakende/katalog";
import { hazirBaslik } from "@/server/dil";
import { urunSayfaBasligi } from "@/server/magaza-basligi";

import { UrunKapali, urunKapisi } from "../ortak";

/** Sekme başlığı şubenin dilinde ("New product" / "Yeni ürün") */
export async function generateMetadata(): Promise<Metadata> {
  return hazirBaslik(await urunSayfaBasligi(await selectedBranchRow().catch(() => null), "yeni"));
}

/**
 * Yeni ürün (KP-23): bütün katalog alanları; Ürün bul'un "Ürün ekle"si barkodu getirir (?barkod=). Alış maliyeti alanı yalnız
 * yöneticide. Kayıttan sonra ürünün sayfası açılır. Sayfa gizlenince formun durumu yaşar (cacheComponents): başka barkod başka
 * formdur (`key`), kaydedilen form boşalır (`YeniUrunFormu`)
 */
export default function YeniUrunPage({ searchParams }: PageProps<"/panel/magaza/urunler/yeni">) {
  return (
    <Suspense fallback={<PageSkeleton rows={8} />}>
      <Icerik searchParams={searchParams} />
    </Suspense>
  );
}

async function Icerik({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [k, sp] = await Promise.all([urunKapisi("katalog.yonet"), searchParams]);
  if (!k.acik) {
    const m = urunMetinleri(k.dil);
    return (
      <>
        <PageHeader title={m.yeniUrun} path={MAGAZA_URUNLER_YOLU} role={k.me.role} dil={k.dil} />
        <UrunKapali dil={k.dil} neden={k.neden} />
      </>
    );
  }
  const m = urunMetinleri(k.b.dil);
  const ham = Array.isArray(sp.barkod) ? sp.barkod[0] : sp.barkod;
  const barkod = typeof ham === "string" ? (barkodYaz(ham.slice(0, 80)) ?? "") : "";
  const [agac, azVarsayilan] = await Promise.all([katalogAgaci(k.kisi, k.sube.id, "hepsi"), magazaAzVarsayilani(k.kisi, k.sube.id)]);
  return (
    <DilKoku dil={k.b.dil} saatDilimi={k.b.saatDilimi}>
      <div lang={k.b.dil}>
        <Link href={MAGAZA_URUNLER_YOLU} className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-ink-mute hover:text-ink">
          <ChevronLeft size={16} aria-hidden="true" />
          {m.geri}
        </Link>
        <PageHeader title={m.yeniUrun} path={MAGAZA_URUNLER_YOLU} role={k.me.role} dil={k.b.dil} description={k.sube.name} />
        <div className="max-w-3xl rounded-card bg-surface p-4 ring-1 ring-line sm:p-6">
          <YeniUrunFormu
            key={barkod}
            subeId={k.sube.id}
            dil={k.b.dil}
            currency={k.b.currency}
            yerel={k.b.yerel}
            kesir={k.kesir}
            maliyet={maliyetGorur(k.me.role)}
            on={{ barkod }}
            kategoriOnerileri={agacDuzlestir(agac.kokler).map((d) => d.yol)}
            vergi={k.vergi}
          azVarsayilan={azVarsayilan.esik}
            okuyucu={k.okuyucu}
          />
        </div>
      </div>
    </DilKoku>
  );
}
