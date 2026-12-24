import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { SayimAcFormu } from "@/components/magaza/sayim-ac-formu";
import { PageHeader } from "@/components/panel/page-header";
import { PageSkeleton } from "@/components/ui/misc";
import { MAGAZA_SAYIM_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import { kategoriAgaci } from "@/lib/perakende/sayim-sozluk";
import { depoSecenekleri } from "@/server/perakende/ic-depo";
import { acikSayim, acilisBekleniyor, acilisSecilebilir, sayimKategorileri } from "@/server/perakende/stok-belgesi";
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
 * yer yalnız İç depolar açık, kasa depoları biliyor ve etkin depo varken (depoSecenekleri boşsa form bugünkü gibi)
 */
export default function SayimAcPage() {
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
        <PageHeader title={m.sayimAc} path={MAGAZA_SAYIM_YOLU} role={k.me.role} dil={k.dil} />
        <MagazaKapali dil={k.dil} neden={k.neden} />
      </>
    );
  const kisi = stokKisisiOf(k.me);
  const acik = await acikSayim(kisi, k.sube.id);
  if (acik) redirect(`${MAGAZA_SAYIM_YOLU}/${acik}`);
  const [yollar, acilis, bekleniyor, depolar] = await Promise.all([sayimKategorileri(kisi, k.sube.id), acilisSecilebilir(kisi, k.sube.id), acilisBekleniyor(kisi, k.sube.id), depoSecenekleri(kisi, k.sube.id)]);
  return (
    <DilKoku dil={k.dil}>
      <div lang={k.dil}>
        <PageHeader title={m.sayimAc} path={MAGAZA_SAYIM_YOLU} role={k.me.role} dil={k.dil} description={k.sube.name} />
        <SayimAcFormu sube={k.sube.id} dil={k.dil} kategoriler={kategoriAgaci(yollar)} acilisSecilebilir={acilis} acilisBekleniyor={bekleniyor} depolar={depolar} />
      </div>
    </DilKoku>
  );
}
