import { ChevronLeft, LayoutGrid } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { BolumlerArasi } from "@/components/magaza/bolumler-arasi";
import { Uyari } from "@/components/magaza/sayim-bitir";
import { HerGeliste } from "@/components/panel/her-geliste";
import { PageHeader } from "@/components/panel/page-header";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { tasimaAdresi, tasimaAdresiOku, tasimaBaslangici } from "@/lib/perakende/depo-bolumu";
import { depoBolumuMetinleri } from "@/lib/perakende/depo-bolumu-metin";
import { depoYolu, MAGAZA_BOLUMLER_ARASI_YOLU, MAGAZA_DEPO_TRANSFERI_YOLU, MAGAZA_DEPOLAR_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { magazaEsanlamlari } from "@/lib/perakende/magaza-arama";
import { can } from "@/lib/roles";
import { selectedBranchRow } from "@/server/branch-scope";
import { hazirBaslik } from "@/server/dil";
import { bolumlerArasiSayfaBasligi } from "@/server/magaza-basligi";
import { bolumdekiler, tasimaDepolari, urununBolumleri } from "@/server/perakende/depo-bolumu";

import { depoKapisi, MagazaKapali, magazaKapisi, stokKisisiOf } from "../sayim/kapi";

/** Sekme başlığı şubenin dilinde ("Move between sections" / "Bölümler arası taşıma") */
export async function generateMetadata(): Promise<Metadata> {
  return hazirBaslik(await bolumlerArasiSayfaBasligi(await selectedBranchRow().catch(() => null)));
}

/**
 * Bölümler arası taşıma (docs/MAGAZA-STOK.md › Bölümler arası taşıma): deponun bir bölümündeki (ya da Bölümsüz'deki) ürünler
 * listeden ya da okutularak başka bölüme alınır; belge ve sayım açılmaz, deponun toplamı değişmez. Kapı `stok.say` ve İç
 * depolar özelliği. Menüde yok: depo transferi, Ürün bul, Stok özeti ve deponun bölümlerinden açılır; adres nereden, nereye ve
 * ürünü taşır (`tasimaAdresiOku`)
 */
export default function BolumlerArasiPage({ searchParams }: PageProps<"/panel/magaza/bolumler-arasi">) {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <Icerik searchParams={searchParams} />
    </Suspense>
  );
}

async function Icerik({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [kapi, sorgu] = await Promise.all([magazaKapisi(), searchParams]);
  const k = depoKapisi(kapi);
  const m = depoBolumuMetinleri(k.dil);
  if (!k.acik)
    return (
      <>
        <PageHeader title={m.tasima.baslik} path={MAGAZA_BOLUMLER_ARASI_YOLU} role={k.me.role} dil={k.dil} />
        <MagazaKapali dil={k.dil} neden={k.neden} baslik={m.tasima.baslik} />
      </>
    );
  const kisi = stokKisisiOf(k.me);
  const yetkili = can(k.me.role, "stok.onay");
  const depolar = await tasimaDepolari(kisi, k.sube.id);
  const { depo, adres, secilemeyen } = tasimaBaslangici(tasimaAdresiOku(sorgu), depolar);
  const verilen = adres.depo === undefined ? undefined : depo;
  const urun = verilen && adres.urun !== undefined ? await urununBolumleri(kisi, k.sube.id, verilen.id, adres.urun) : null;
  const ilk = depo && adres.kaynak !== undefined ? await bolumdekiler(kisi, k.sube.id, depo.id, adres.kaynak) : null;
  const geri = verilen && yetkili ? { yol: depoYolu(verilen.id), ad: `${verilen.ad}: ${m.baslik}` } : { yol: MAGAZA_DEPO_TRANSFERI_YOLU, ad: m.tasima.transfer };
  return (
    <DilKoku dil={k.dil}>
      <div lang={k.dil} className="max-w-3xl">
        <Link href={geri.yol} className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-ink-mute hover:text-ink" data-geri="">
          <ChevronLeft size={16} aria-hidden="true" />
          {geri.ad}
        </Link>
        <PageHeader title={m.tasima.baslik} path={MAGAZA_BOLUMLER_ARASI_YOLU} role={k.me.role} dil={k.dil} description={m.tasima.aciklama} />
        {depo && secilemeyen ? (
          <div className="mb-4" data-depo-secilemez="">
            <Uyari ton="warn">{m.tasima.depoSecilemez}</Uyari>
          </div>
        ) : null}
        {depo ? (
          <HerGeliste>
            <BolumlerArasi
              key={tasimaAdresi("", adres)}
              sube={k.sube.id}
              kisiId={k.me.id}
              dil={k.dil}
              yerel={k.yerel}
              okuyucu={k.okuyucu}
              depolar={depolar}
              depo={depo.id}
              adres={adres}
              ilk={ilk}
              urun={urun}
              esanlamli={magazaEsanlamlari(k.sube)}
            />
          </HerGeliste>
        ) : (
          <EmptyState
            icon={<LayoutGrid size={22} aria-hidden="true" />}
            title={m.bos}
            description={m.tasima.bolumluYok}
            action={
              yetkili ? (
                <ButtonLink href={MAGAZA_DEPOLAR_YOLU} variant="secondary" size="lg">
                  {m.depolar}
                </ButtonLink>
              ) : undefined
            }
          />
        )}
      </div>
    </DilKoku>
  );
}
