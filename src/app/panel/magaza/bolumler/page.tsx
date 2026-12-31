import { Warehouse } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { BolumNotlari } from "@/components/magaza/bolum-notlari";
import { DepoBolumleri, type BolumSecimi } from "@/components/magaza/depo-bolumleri";
import { PageHeader } from "@/components/panel/page-header";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { rafNotlari } from "@/lib/perakende/bolum-yerlesim";
import { depoMaketiMetinleri } from "@/lib/perakende/depo-maketi-metin";
import { icDepoMetinleri } from "@/lib/perakende/ic-depo-metin";
import { bolumlerYolu, MAGAZA_BOLUMLER_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { MAGAZA_ANAHTARI } from "@/lib/perakende/sayim-acma";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import { saatDilimiOf } from "@/lib/perakende/urun-ekrani";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import { selectedBranchRow } from "@/server/branch-scope";
import { hazirBaslik } from "@/server/dil";
import { bolumlerSayfaBasligi } from "@/server/magaza-basligi";
import { bolumdekiler, depoBolumleriniListele, type DepoBolumleri as Bolumler } from "@/server/perakende/depo-bolumu";
import { bolumYerleri, magazaBolumleriniListele, type BolumYeri } from "@/server/perakende/yer-bolumleri";

import { depoKapisi, MagazaKapali, magazaKapisi, stokKisisiOf } from "../sayim/kapi";

/** Sekme başlığı şubenin dilinde ("Sections" / "Bölümler") */
export async function generateMetadata(): Promise<Metadata> {
  return hazirBaslik(await bolumlerSayfaBasligi(await selectedBranchRow().catch(() => null)));
}

/**
 * Bölümler (docs/MAGAZA-STOK.md › Depo görünümü): Mağaza'nın ve iç depoların bölümleri tek ekranda, üstte üç boyutlu görünüm.
 * `?yer=<depo>` (yoksa Mağaza), `?bolum=<bölüm|yok>` seçili açılır. Stok menüsünden, sayım listesinden ve Depolar'ın "Bölümler
 * (n)" bağlantısından gelinir. Kapı `stok.onay`; depo için ayrıca İç depolar özelliği, Mağaza için gerekmez. Başka şubenin ya da
 * olmayan depo "bulunamadı"
 */
export default function BolumlerPage({ searchParams }: PageProps<"/panel/magaza/bolumler">) {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <Icerik searchParams={searchParams} />
    </Suspense>
  );
}

type Sorgu = Record<string, string | string[] | undefined>;
const KIMLIK = /^[1-9]\d{0,8}$/;
const secimOku = (v: Sorgu[string]): BolumSecimi => (v === "yok" ? "yok" : typeof v === "string" && KIMLIK.test(v) ? Number(v) : null);

async function Icerik({ searchParams }: { searchParams: Promise<Sorgu> }) {
  const [kapi, q] = await Promise.all([magazaKapisi("stok.onay"), searchParams]);
  const istenen = typeof q.yer === "string" && q.yer !== MAGAZA_ANAHTARI ? q.yer : null;
  const k = istenen === null ? kapi : depoKapisi(kapi);
  const m = depoMaketiMetinleri(k.dil);
  if (!k.acik)
    return (
      <>
        <PageHeader title={m.sayfa} path={MAGAZA_BOLUMLER_YOLU} role={k.me.role} dil={k.dil} />
        <MagazaKapali dil={k.dil} neden={k.neden} baslik={m.sayfa} />
      </>
    );
  const kisi = stokKisisiOf(k.me);
  const yerler = await bolumYerleri(kisi, k.sube.id);
  const adi = (y: BolumYeri) => y.ad ?? sayimMetinleri(k.dil).magaza;
  const yer = istenen === null ? yerler[0] : KIMLIK.test(istenen) ? yerler.find((y) => y.id === Number(istenen)) : undefined;
  const gorunen = yerler.filter((y) => !y.arsiv || y === yer);
  const secim = secimOku(q.bolum);
  return (
    <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
      <div lang={k.dil} className="flex flex-col gap-4">
        <PageHeader title={m.sayfa} path={MAGAZA_BOLUMLER_YOLU} role={k.me.role} dil={k.dil} description={`${k.sube.name} · ${m.aciklama}`} />
        {gorunen.length > 1 || !yer ? (
          <nav className="flex flex-wrap gap-1.5" aria-label={m.yerler} data-bolum-yerleri="">
            {gorunen.map((y) => (
              <Link
                key={y.id ?? MAGAZA_ANAHTARI}
                href={bolumlerYolu(y.id)}
                aria-current={y === yer ? "page" : undefined}
                aria-label={m.yerSayisi(adi(y), y.bolum)}
                className={cn("inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full px-4 text-sm ring-1 ring-inset [overflow-wrap:anywhere]", y === yer ? "bg-ink text-on-solid ring-ink" : "bg-surface text-ink ring-line-strong hover:bg-sunken")}
                data-bolum-yeri={y.id ?? MAGAZA_ANAHTARI}
              >
                {adi(y)}
                <span className="tabular-nums opacity-70">{y.bolum}</span>
              </Link>
            ))}
          </nav>
        ) : null}
        {!yer ? (
          <EmptyState icon={<Warehouse size={22} aria-hidden="true" />} title={icDepoMetinleri(k.dil).hata.yok} />
        ) : yer.id === null ? (
          <DepoBolumleri
            key={MAGAZA_ANAHTARI}
            sube={k.sube.id}
            dil={k.dil}
            okuyucu={k.okuyucu}
            yer={adi(yer)}
            secim={secim}
            veri={{ depo: { id: null, arsiv: false }, bolumsuz: null, ...(await magazaBolumleriniListele(kisi, k.sube.id, { yerel: k.yerel, saatDilimi: saatDilimiOf(k.sube.country), dil: k.dil })) }}
          />
        ) : (
          <Depo kisi={kisi} sube={k.sube.id} dil={k.dil} okuyucu={k.okuyucu} depo={yer.id} ad={adi(yer)} secim={secim} />
        )}
      </div>
    </DilKoku>
  );
}

type Kisi = ReturnType<typeof stokKisisiOf>;

async function Depo({ kisi, sube, dil, okuyucu, depo, ad, secim }: { kisi: Kisi; sube: string; dil: SubeDili; okuyucu: boolean; depo: number; ad: string; secim: BolumSecimi }) {
  const veri = await depoBolumleriniListele(kisi, sube, depo);
  return (
    <>
      <DepoBolumleri key={depo} sube={sube} dil={dil} okuyucu={okuyucu} yer={ad} secim={secim} veri={veri} />
      {!veri.depo.arsiv && veri.bolumsuz?.urun ? (
        <Suspense fallback={null}>
          <Notlar kisi={kisi} sube={sube} dil={dil} veri={veri} />
        </Suspense>
      ) : null}
    </>
  );
}

/** Bölümsüz ürünlerin sayımda yazılmış rafları: bölüm yapılır ya da var olan bölüme taşınır. Depo sayımdayken taşınmaz, liste boş */
async function Notlar({ kisi, sube, dil, veri }: { kisi: Kisi; sube: string; dil: SubeDili; veri: Bolumler }) {
  const notlar = rafNotlari(await bolumdekiler(kisi, sube, veri.depo.id, null), dil);
  return <BolumNotlari sube={sube} depo={veri.depo.id} dil={dil} notlar={notlar} bolumler={veri.bolumler} />;
}
