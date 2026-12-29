import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { DepoListesi } from "@/components/magaza/depo-listesi";
import { Uyari } from "@/components/magaza/sayim-bitir";
import { PageHeader } from "@/components/panel/page-header";
import { PageSkeleton } from "@/components/ui/misc";
import { icDepoMetinleri } from "@/lib/perakende/ic-depo-metin";
import { MAGAZA_DEPOLAR_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { depoSeviyede } from "@/lib/perakende/stok-kasa";
import { selectedBranchRow } from "@/server/branch-scope";
import { hazirBaslik } from "@/server/dil";
import { depolarSayfaBasligi } from "@/server/magaza-basligi";
import { bolumSayilari } from "@/server/perakende/depo-bolumu";
import { depolariListele } from "@/server/perakende/ic-depo";
import { kasaStokDestegi } from "@/server/perakende/stok-belgesi";

import { depoKapisi, MagazaKapali, magazaKapisi, stokKisisiOf } from "../sayim/kapi";

/** Sekme başlığı şubenin dilinde ("Stockrooms" / "Depolar") */
export async function generateMetadata(): Promise<Metadata> {
  return hazirBaslik(await depolarSayfaBasligi(await selectedBranchRow().catch(() => null)));
}

/**
 * Mağazanın iç depoları (docs/MAGAZA-STOK.md › İç depolar ve depo transferi): liste (arşivdekiler dahil), yeni depo, düzenleme,
 * arşiv. Kapı `stok.onay` (yönetici, müdür; personel kendi ana ekranına döner) ve İç depolar özelliği (depoKapisi). Kasa depoları
 * bilmiyorsa (sözleşme seviyesi 3'ün altı) üstte kasanın cümlesi: depolar yine açılıp adlandırılır, belgede seçilemez.
 * Kafede, "Tümü"de, stoğu ya da iç depoları kapalı mağazada ve şubesiz kişide veri katmanına inmeden tek cümlelik boş durum
 */
export default function DepolarPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <Icerik />
    </Suspense>
  );
}

async function Icerik() {
  const k = depoKapisi(await magazaKapisi("stok.onay"));
  const m = icDepoMetinleri(k.dil);
  if (!k.acik)
    return (
      <>
        <PageHeader title={m.baslik} path={MAGAZA_DEPOLAR_YOLU} role={k.me.role} dil={k.dil} />
        <MagazaKapali dil={k.dil} neden={k.neden} baslik={m.baslik} />
      </>
    );
  const kisi = stokKisisiOf(k.me);
  const [depolar, kasa, bolumler] = await Promise.all([depolariListele(kisi, k.sube.id), kasaStokDestegi(k.sube.id), bolumSayilari(kisi, k.sube.id)]);
  return (
    <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
      <div lang={k.dil} className="flex flex-col gap-4">
        <PageHeader title={m.baslik} path={MAGAZA_DEPOLAR_YOLU} role={k.me.role} dil={k.dil} description={`${k.sube.name} · ${m.aciklama}`} />
        {depoSeviyede(kasa.seviye) ? null : (
          <Uyari ton="warn">
            <span data-depo-kasa-eski="">{m.hata.kasa_eski}</span>
          </Uyari>
        )}
        <DepoListesi sube={k.sube.id} dil={k.dil} depolar={depolar.map((d) => ({ ...d, bolum: bolumler[d.id] ?? 0 }))} />
      </div>
    </DilKoku>
  );
}
