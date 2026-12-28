import { ChevronLeft, Warehouse } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { BolumNotlari } from "@/components/magaza/bolum-notlari";
import { DepoBolumleri } from "@/components/magaza/depo-bolumleri";
import { PageHeader } from "@/components/panel/page-header";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { rafNotlari } from "@/lib/perakende/bolum-yerlesim";
import { depoBolumuMetinleri } from "@/lib/perakende/depo-bolumu-metin";
import { icDepoMetinleri } from "@/lib/perakende/ic-depo-metin";
import { MAGAZA_DEPOLAR_YOLU } from "@/lib/perakende/magaza-ekranlari";
import type { SubeDili } from "@/lib/sube-tipi";
import { selectedBranchRow } from "@/server/branch-scope";
import { hazirBaslik } from "@/server/dil";
import { depoBolumleriSayfaBasligi } from "@/server/magaza-basligi";
import { bolumdekiler, depoBolumleriniListele, type DepoBolumleri as Bolumler } from "@/server/perakende/depo-bolumu";
import { UserError } from "@/server/user-error";

import { depoKapisi, MagazaKapali, magazaKapisi, stokKisisiOf } from "../../sayim/kapi";

/** Sekme başlığı şubenin dilinde ("Sections" / "Bölümler") */
export async function generateMetadata(): Promise<Metadata> {
  return hazirBaslik(await depoBolumleriSayfaBasligi(await selectedBranchRow().catch(() => null)));
}

/**
 * Deponun bölümleri (docs/MAGAZA-STOK.md › Depo bölümleri): ekle, adını değiştir, arşivle; her bölümdeki ürün ve adet, Bölümsüz.
 * Depolar listesinin "Bölümler (n)" bağlantısıyla açılır (menüde ve palette yok). Kapı Depolar'ınkiyle aynı: `stok.onay` ve İç
 * depolar özelliği. Başka şubenin ya da olmayan depo "bulunamadı"
 */
export default function DepoBolumleriPage({ params }: PageProps<"/panel/magaza/depolar/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <Icerik params={params} />
    </Suspense>
  );
}

async function Icerik({ params }: { params: Promise<{ id: string }> }) {
  const [kapi, { id }] = await Promise.all([magazaKapisi("stok.onay"), params]);
  const k = depoKapisi(kapi);
  const m = depoBolumuMetinleri(k.dil);
  if (!k.acik)
    return (
      <>
        <PageHeader title={m.baslik} path={MAGAZA_DEPOLAR_YOLU} role={k.me.role} dil={k.dil} />
        <MagazaKapali dil={k.dil} neden={k.neden} baslik={m.baslik} />
      </>
    );
  const geri = (
    <Link href={MAGAZA_DEPOLAR_YOLU} className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-ink-mute hover:text-ink" data-geri="">
      <ChevronLeft size={16} aria-hidden="true" />
      {m.depolar}
    </Link>
  );
  let veri: Bolumler;
  try {
    veri = await depoBolumleriniListele(stokKisisiOf(k.me), k.sube.id, /^\d{1,10}$/.test(id) ? Number(id) : 0);
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    return (
      <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
        <div lang={k.dil}>
          {geri}
          <EmptyState icon={<Warehouse size={22} aria-hidden="true" />} title={icDepoMetinleri(k.dil).hata.yok} />
        </div>
      </DilKoku>
    );
  }
  return (
    <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
      <div lang={k.dil} className="flex flex-col gap-4">
        <div>
          {geri}
          <PageHeader title={`${veri.depo.ad}: ${m.baslik}`} path={MAGAZA_DEPOLAR_YOLU} role={k.me.role} dil={k.dil} description={`${k.sube.name} · ${m.aciklama}`} />
        </div>
        <DepoBolumleri sube={k.sube.id} dil={k.dil} okuyucu={k.okuyucu} veri={veri} />
        {!veri.depo.arsiv && veri.bolumsuz?.urun ? (
          <Suspense fallback={null}>
            <Notlar kisi={stokKisisiOf(k.me)} sube={k.sube.id} dil={k.dil} veri={veri} />
          </Suspense>
        ) : null}
      </div>
    </DilKoku>
  );
}

/** Bölümsüz ürünlerin sayımda yazılmış rafları: bölüm yapılır ya da var olan bölüme taşınır. Depo sayımdayken taşınmaz, liste boş */
async function Notlar({ kisi, sube, dil, veri }: { kisi: ReturnType<typeof stokKisisiOf>; sube: string; dil: SubeDili; veri: Bolumler }) {
  const notlar = rafNotlari(await bolumdekiler(kisi, sube, veri.depo.id, null), dil);
  return <BolumNotlari sube={sube} depo={veri.depo.id} dil={dil} notlar={notlar} bolumler={veri.bolumler} />;
}
