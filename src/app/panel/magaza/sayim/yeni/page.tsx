import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { SayimAcFormu } from "@/components/magaza/sayim-ac-formu";
import { PageHeader } from "@/components/panel/page-header";
import { PageSkeleton } from "@/components/ui/misc";
import { acikSayimYolu, MAGAZA_SAYIM_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import { MAGAZA_ANAHTARI } from "@/lib/perakende/sayim-acma";
import { kategoriAgaci } from "@/lib/perakende/sayim-sozluk";
import { saatDilimiOf } from "@/lib/perakende/urun-ekrani";
import { depoSecenekleri } from "@/server/perakende/ic-depo";
import { acikSayim, acilisBekleniyor, acilisSecilebilir, beklenenGorur, sayimKategorileri } from "@/server/perakende/stok-belgesi";
import { bolumOnerileri, sayilacakBolumler, sonTamSayimlar } from "@/server/perakende/yer-bolumleri";
import { selectedBranchRow } from "@/server/branch-scope";
import { hazirBaslik } from "@/server/dil";
import { sayimSayfaBasligi } from "@/server/magaza-basligi";

import { MagazaKapali, magazaKapisi, stokKisisiOf } from "../kapi";

/** Sekme başlığı şubenin dilinde (İngilizce mağazada "Start a count") */
export async function generateMetadata(): Promise<Metadata> {
  return hazirBaslik(await sayimSayfaBasligi(await selectedBranchRow().catch(() => null), "yeni"));
}

/**
 * Sayım aç (KP-48a): tam ya da kategori (KP-20 kataloğunun kategori yollarından ağaç). Açılış sayımı yalnız yetkiliye
 * (`stok.onay`) ve şubede uygulanmış sayım yokken görünür; veri katmanı ayrıca denetler. Uygulanmış sayım yokken başka sayım
 * açan herkes uyarılır (onaylanınca açılış sayımı kapanır). Açık sayım varsa ona gider. Sayılan
 * yer yalnız İç depolar açık, kasa depoları biliyor ve etkin depo varken (depoSecenekleri boşsa yer sorulmaz: Mağaza). Bölüm sayımı
 * her yerde açılır, adı burada yazılabilir; `?depo=magaza|<kimlik>&bolum=`: bölümler sayfasındaki "Bu bölümü say"
 */
export default function SayimAcPage({ searchParams }: PageProps<"/panel/magaza/sayim/yeni">) {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <Icerik searchParams={searchParams} />
    </Suspense>
  );
}

const kimlikOku = (v: string | string[] | undefined) => (typeof v === "string" && /^[1-9]\d{0,8}$/.test(v) ? Number(v) : null);

async function Icerik({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [k, q] = await Promise.all([magazaKapisi(), searchParams]);
  const m = sayimMetinleri(k.dil);
  if (!k.acik)
    return (
      <>
        <PageHeader title={m.sayimAc} path={MAGAZA_SAYIM_YOLU} role={k.me.role} dil={k.dil} />
        <MagazaKapali dil={k.dil} neden={k.neden} />
      </>
    );
  const kisi = stokKisisiOf(k.me);
  const acik = await acikSayim(kisi, k.sube.id);
  if (acik) redirect(acikSayimYolu(acik));
  const [yollar, acilis, bekleniyor, depolar] = await Promise.all([sayimKategorileri(kisi, k.sube.id), acilisSecilebilir(kisi, k.sube.id), acilisBekleniyor(kisi, k.sube.id), depoSecenekleri(kisi, k.sube.id)]);
  const depoIds = depolar.map((d) => d.id);
  const takvim = { yerel: k.yerel, saatDilimi: saatDilimiOf(k.sube.country), dil: k.dil };
  const [bolumler, sonTam, oneriler] = await Promise.all([sayilacakBolumler(kisi, k.sube.id, depoIds, takvim), sonTamSayimlar(kisi, k.sube.id, depoIds, takvim), bolumOnerileri(kisi, k.sube.id, depoIds)]);
  const [depo, bolum] = [kimlikOku(q.depo), kimlikOku(q.bolum)];
  const secim = bolum && (depo || q.depo === MAGAZA_ANAHTARI) ? { yer: depo, bolum } : null;
  return (
    <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
      <div lang={k.dil}>
        <PageHeader title={m.sayimAc} path={MAGAZA_SAYIM_YOLU} role={k.me.role} dil={k.dil} description={k.sube.name} />
        <SayimAcFormu sube={k.sube.id} dil={k.dil} kategoriler={kategoriAgaci(yollar)} acilisSecilebilir={acilis} acilisBekleniyor={bekleniyor} depolar={depolar} bolumler={bolumler} sonTam={sonTam} oneriler={oneriler} duzenler={beklenenGorur(k.me.role)} okuyucu={k.okuyucu} secim={secim} />
      </div>
    </DilKoku>
  );
}
