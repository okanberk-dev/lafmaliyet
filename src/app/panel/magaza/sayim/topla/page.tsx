import { ChevronLeft, ScanBarcode } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { SayimTopla } from "@/components/magaza/sayim-topla";
import { PageHeader } from "@/components/panel/page-header";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { MAGAZA_SAYIM_YOLU, sayimToplaYolu } from "@/lib/perakende/magaza-ekranlari";
import { MAGAZA_ANAHTARI } from "@/lib/perakende/sayim-acma";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import { ekranGirdisi, ilkSecim } from "@/lib/perakende/sayim-topla";
import { sayimToplaMetinleri } from "@/lib/perakende/sayim-topla-metin";
import { cn } from "@/lib/utils";
import { selectedBranchRow } from "@/server/branch-scope";
import { getDb } from "@/server/db";
import { hazirBaslik } from "@/server/dil";
import { sayimToplaSayfaBasligi } from "@/server/magaza-basligi";
import { depoSecenekleri } from "@/server/perakende/ic-depo";
import { toplamaEkrani, toplamaOnizle, toplanabilirYerler } from "@/server/perakende/sayim-topla";
import { UserError } from "@/server/user-error";

import { MagazaKapali, magazaKapisi, stokKisisiOf } from "../kapi";

/** Sekme başlığı şubenin dilinde ("Add up earlier counts" / "Önceki sayımları topla") */
export async function generateMetadata(): Promise<Metadata> {
  return hazirBaslik(await sayimToplaSayfaBasligi(await selectedBranchRow().catch(() => null)));
}

/**
 * Önceki sayımları toplama (docs/MAGAZA-STOK.md › Önceki sayımları toplama; `stok.onay`): aynı yerin eski sayımları bölüm olur, stok
 * toplamlarına getirilir. Sayım listesinden açılır (menüde ve palette yok). `?yer=magaza|<depo>`; verilmezse toplanabilecek sayımı
 * olan ilk yer. Sayfa yalnız okur: yazan tek şey ekrandaki "Stoğu topla"dır
 */
export default function SayimToplaPage({ searchParams }: PageProps<"/panel/magaza/sayim/topla">) {
  return (
    <Suspense fallback={<PageSkeleton rows={8} />}>
      <Icerik searchParams={searchParams} />
    </Suspense>
  );
}

async function Icerik({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [k, q] = await Promise.all([magazaKapisi("stok.onay"), searchParams]);
  const m = sayimToplaMetinleri(k.dil);
  if (!k.acik)
    return (
      <>
        <PageHeader title={m.baslik} path={sayimToplaYolu()} role={k.me.role} dil={k.dil} />
        <MagazaKapali dil={k.dil} neden={k.neden} baslik={m.baslik} />
      </>
    );
  const kisi = stokKisisiOf(k.me);
  const [olan, depolar] = await Promise.all([toplanabilirYerler(getDb(), k.sube.id), depoSecenekleri(kisi, k.sube.id)]);
  const adOf = new Map<number | null, string>([[null, sayimMetinleri(k.dil).magaza], ...depolar.map((d): [number, string] => [d.id, d.ad])]);
  const yerler = olan.filter((x) => adOf.has(x));
  const istenen = q.yer === MAGAZA_ANAHTARI ? null : typeof q.yer === "string" && /^[1-9]\d{0,8}$/.test(q.yer) && adOf.has(Number(q.yer)) ? Number(q.yer) : undefined;
  const yer = istenen !== undefined ? istenen : (yerler[0] ?? null);
  const ekran = await toplamaEkrani(kisi, k.sube.id, yer, { ad: m.bolumAdi, dil: k.dil });
  const yeter = ekran.sayimlar.filter((x) => x.secim.secilir).length > 1;
  const ilk = yeter ? ekranGirdisi(ilkSecim(ekran, k.dil)) : null;
  // Açılışta hazır gelsin; gelmezse ekran yeniden ister ve nedenini yazar
  const onizleme = ilk?.secilen.length
    ? await toplamaOnizle(kisi, k.sube.id, yer, ilk).catch((e: unknown) => {
        if (e instanceof UserError) return null;
        throw e;
      })
    : null;
  return (
    <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
      <div lang={k.dil} className="flex flex-col gap-4">
        <div>
          <Link href={MAGAZA_SAYIM_YOLU} className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-ink-mute hover:text-ink" data-geri="">
            <ChevronLeft size={16} aria-hidden="true" />
            {sayimMetinleri(k.dil).baslik}
          </Link>
          <PageHeader title={m.baslik} path={sayimToplaYolu()} role={k.me.role} dil={k.dil} description={`${k.sube.name} · ${m.aciklama}`} />
        </div>
        {yerler.length > 1 || (yerler.length === 1 && yerler[0] !== yer) ? (
          <nav className="flex flex-wrap gap-1.5" aria-label={m.yer} data-toplama-yerleri="">
            {[...new Set([yer, ...yerler])]
              .sort((a, b) => (a ?? 0) - (b ?? 0))
              .map((x) => (
                <Link
                  key={x ?? MAGAZA_ANAHTARI}
                  href={sayimToplaYolu(x)}
                  aria-current={x === yer ? "page" : undefined}
                  className={cn("inline-flex min-h-11 max-w-full items-center rounded-full px-4 text-sm ring-1 ring-inset [overflow-wrap:anywhere]", x === yer ? "bg-ink text-on-solid ring-ink" : "bg-surface text-ink ring-line-strong hover:bg-sunken")}
                  data-toplama-yeri={x ?? MAGAZA_ANAHTARI}
                >
                  {adOf.get(x)}
                </Link>
              ))}
          </nav>
        ) : null}
        {yeter ? <SayimTopla key={yer ?? MAGAZA_ANAHTARI} sube={k.sube.id} yer={yer} yerAdi={adOf.get(yer) ?? ""} dil={k.dil} yerel={k.yerel} okuyucu={k.okuyucu} ekran={ekran} ilk={onizleme} /> : <EmptyState icon={<ScanBarcode size={22} aria-hidden="true" />} title={m.azSayim} />}
      </div>
    </DilKoku>
  );
}
