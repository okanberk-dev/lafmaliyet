import "server-only";

import { Suspense } from "react";

import { FisAcFormu } from "@/components/magaza/fis-ac-formu";
import { PageHeader } from "@/components/panel/page-header";
import { PageSkeleton } from "@/components/ui/misc";
import type { FisTuru } from "@/lib/perakende/mal-kabul";
import { fisMetinleri } from "@/lib/perakende/mal-kabul-metin";
import { fisYolu } from "@/lib/perakende/magaza-ekranlari";
import { numuneSeviyede } from "@/lib/perakende/stok-kasa";
import { ulkeOf } from "@/lib/sube-tipi";
import { kasaStokDestegi } from "@/server/perakende/stok-belgesi";

import { MagazaKapali, magazaKapisi } from "../sayim/kapi";

/**
 * Mal kabul ya da stok çıkışı aç (KP-49): mal kabulde kaynak, belge numarası, tedarikçi ve not; çıkışta neden ve not. Açmak
 * `stok.say` (personel de açar); çıkışı yalnız yetkili tamamlar. Aynı anda birden çok açık fiş olabilir (sayımdan farklı).
 * Çıkışta "Numune" yalnız kasanın son bildirdiği sözleşme seviyesi 2 ve üstüyse sunulur (S-14)
 */
export function FisAcSayfasi({ tur }: { tur: FisTuru }) {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <Icerik tur={tur} />
    </Suspense>
  );
}

async function Icerik({ tur }: { tur: FisTuru }) {
  const k = await magazaKapisi();
  const tm = fisMetinleri(k.dil).tur[tur];
  const yol = fisYolu(tur);
  if (!k.acik)
    return (
      <>
        <PageHeader title={tm.yeni} path={yol} role={k.me.role} />
        <MagazaKapali dil={k.dil} neden={k.neden} tur={tur} />
      </>
    );
  return (
    <div lang={k.dil}>
      <PageHeader title={tm.yeni} path={yol} role={k.me.role} description={k.sube.name} />
      <FisAcFormu tur={tur} sube={k.sube.id} dil={k.dil} ulke={ulkeOf(k.sube.country).kod} numune={tur === "cikis" && numuneSeviyede((await kasaStokDestegi(k.sube.id)).seviye)} />
    </div>
  );
}
