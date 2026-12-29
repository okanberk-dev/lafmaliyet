import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { SayimDosyaEkrani } from "@/components/magaza/sayim-dosyasi";
import { PageHeader } from "@/components/panel/page-header";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { belgeYolu, MAGAZA_MAL_KABUL_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { fisMetinleri } from "@/lib/perakende/mal-kabul-metin";
import { sayimDosyaMetinleri } from "@/lib/perakende/sayim-dosya-metin";
import { saatDilimiOf } from "@/lib/perakende/urun-ekrani";
import { selectedBranchRow } from "@/server/branch-scope";
import { hazirBaslik } from "@/server/dil";
import { sayimDosyaSayfaBasligi } from "@/server/magaza-basligi";
import { malKabulDosyalari } from "@/server/perakende/sayim-dosya";
import { fisBasligi } from "@/server/perakende/stok-belgesi";
import { UserError } from "@/server/user-error";

import { fisAltSatiri } from "../../../_fis/ortak";
import { MagazaKapali, magazaKapisi, stokKisisiOf } from "../../../sayim/kapi";

/** Sayfanın sunucu eylemleri de bu sınırı alır (dosyadan açılış sayımının sınırı) */
export const maxDuration = 60;

/** Sekme başlığı şubenin dilinde ("Add from file" / "Dosyadan ekle") */
export async function generateMetadata(): Promise<Metadata> {
  return hazirBaslik(await sayimDosyaSayfaBasligi(await selectedBranchRow().catch(() => null), "mal_kabul"));
}

/**
 * Mal kabule dosyadan ekleme (docs/MAGAZA-STOK.md › Mal kabule dosyadan ekleme): tedarikçinin çeki listesi önizlenir, satırları
 * okutma olayı olarak yazılır, dosya geri alınabilir. Kapı mal kabul belgesininki (`stok.say`: okutan ekler; kafe şubesinde ve
 * "Tümü"de tek cümle, mağaza tablolarına inilmez). Yükleme ve geri alma yalnız belge açıkken; kapanmış belgede eklenmiş dosyalar
 * okunur. Alt satırda belgenin kaynağı ve (depoluysa) yeri. Menüye ve palete girmez: okutma ekranının bağlantısıyla açılır
 */
export default function MalKabulDosyaPage({ params }: PageProps<"/panel/magaza/mal-kabul/[id]/dosya">) {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <Icerik params={params} />
    </Suspense>
  );
}

async function Icerik({ params }: { params: Promise<{ id: string }> }) {
  const [k, { id }] = await Promise.all([magazaKapisi("stok.say"), params]);
  const m = sayimDosyaMetinleri(k.dil, "mal_kabul").ekran;
  if (!k.acik)
    return (
      <>
        <PageHeader title={m.baslik} path={MAGAZA_MAL_KABUL_YOLU} role={k.me.role} dil={k.dil} />
        <MagazaKapali dil={k.dil} neden={k.neden} tur="mal_kabul" />
      </>
    );
  const fm = fisMetinleri(k.dil);
  const tm = fm.tur.mal_kabul;
  const kisi = stokKisisiOf(k.me);
  let belge: Awaited<ReturnType<typeof fisBasligi>>;
  try {
    belge = await fisBasligi(kisi, /^\d{1,10}$/.test(id) ? Number(id) : 0, k.sube.id, "mal_kabul");
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    return (
      <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
        <div lang={k.dil}>
          <Geri href={MAGAZA_MAL_KABUL_YOLU} metin={tm.baslik} />
          <EmptyState title={tm.belgeYok} />
        </div>
      </DilKoku>
    );
  }
  const dosyalar = await malKabulDosyalari(kisi, k.sube.id, belge.id);
  return (
    <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
      <div lang={k.dil}>
        <Geri href={belgeYolu("mal_kabul", belge.id)} metin={m.sayimaDon} />
        <PageHeader
          title={m.baslik}
          path={MAGAZA_MAL_KABUL_YOLU}
          role={k.me.role}
          dil={k.dil}
          description={
            <span className="[overflow-wrap:anywhere]">{[tm.belgeAdi(belge.id), fisAltSatiri(belge, "mal_kabul", k.dil), belge.depo?.ad].filter(Boolean).join(" · ")}</span>
          }
        />
        <SayimDosyaEkrani
          tur="mal_kabul"
          subeId={k.sube.id}
          belgeId={belge.id}
          dil={k.dil}
          yerel={k.yerel}
          saatDilimi={saatDilimiOf(k.sube.country)}
          acik={belge.okutmayaAcik}
          dosyalar={dosyalar}
        />
      </div>
    </DilKoku>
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
