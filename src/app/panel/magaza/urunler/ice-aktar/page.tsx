import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { IceAktarma } from "@/components/magaza/ice-aktarma";
import { PageHeader } from "@/components/panel/page-header";
import { PageSkeleton } from "@/components/ui/misc";
import { iceAktarmaMetinleri } from "@/lib/perakende/ice-aktarma-metin";
import { MAGAZA_URUNLER_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { urunMetinleri } from "@/lib/perakende/urun-metin";
import { selectedBranchRow } from "@/server/branch-scope";
import { iceAktarmaGecmisi, iceAktarmaGetir } from "@/server/perakende/ice-aktarma";
import { maliyetGorur } from "@/server/perakende/katalog";
import { hazirBaslik } from "@/server/dil";
import { urunSayfaBasligi } from "@/server/magaza-basligi";

import { UrunKapali, urunKapisi } from "../ortak";

/** Önizleme ve uygulama 10.000 satırda birkaç saniye sürer; sayfanın sunucu eylemleri de bu sınırı alır */
export const maxDuration = 60;

/** Sekme başlığı şubenin dilinde ("Import products" / "Ürünleri içe aktar") */
export async function generateMetadata(): Promise<Metadata> {
  return hazirBaslik(await urunSayfaBasligi(await selectedBranchRow().catch(() => null), "ice_aktar"));
}

/**
 * Ürünleri toplu içe aktarma (KP-21; docs/PERAKENDE-KATALOG.md §10): katalog şablonunu indir, dosya seç, önizle, onayla
 * uygula, gerekirse geri al. Yönetici ve müdür (katalog.yonet); personel ve kafe şubesi açamaz. `?aktarma=<id>` bir aktarmanın
 * sonucunu yeniden açar (uygulamadan ya da geri almadan sonra sayfa onunla yenilenir)
 */
export default function IceAktarPage({ searchParams }: PageProps<"/panel/magaza/urunler/ice-aktar">) {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <Icerik searchParams={searchParams} />
    </Suspense>
  );
}

async function Icerik({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [k, sp] = await Promise.all([urunKapisi("katalog.yonet"), searchParams]);
  if (!k.acik) {
    const m = iceAktarmaMetinleri(k.dil);
    return (
      <>
        <PageHeader title={m.baslik} path={MAGAZA_URUNLER_YOLU} role={k.me.role} dil={k.dil} />
        <UrunKapali dil={k.dil} neden={k.neden} />
      </>
    );
  }
  const m = iceAktarmaMetinleri(k.b.dil);
  const ham = Array.isArray(sp.aktarma) ? sp.aktarma[0] : sp.aktarma;
  const aktarmaId = typeof ham === "string" && /^\d{1,10}$/.test(ham) ? Number(ham) : null;
  const [gecmis, secili] = await Promise.all([
    iceAktarmaGecmisi(k.kisi, k.sube.id),
    aktarmaId === null ? Promise.resolve(null) : iceAktarmaGetir(k.kisi, k.sube.id, aktarmaId),
  ]);
  return (
    <DilKoku dil={k.b.dil} saatDilimi={k.b.saatDilimi}>
      <div lang={k.b.dil}>
        <Link href={MAGAZA_URUNLER_YOLU} className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-ink-mute hover:text-ink">
          <ChevronLeft size={16} aria-hidden="true" />
          {urunMetinleri(k.b.dil).geri}
        </Link>
        <PageHeader title={m.baslik} path={MAGAZA_URUNLER_YOLU} role={k.me.role} dil={k.b.dil} description={m.aciklama(k.sube.name)} />
        <IceAktarma
          key={secili ? `${secili.id}-${secili.durum}` : "yeni"}
          subeId={k.sube.id}
          dil={k.b.dil}
          yerel={k.b.yerel}
          currency={k.b.currency}
          country={k.sube.country ?? null}
          saatDilimi={k.b.saatDilimi}
          maliyet={maliyetGorur(k.me.role)}
          gecmis={gecmis}
          secili={secili}
        />
      </div>
    </DilKoku>
  );
}
