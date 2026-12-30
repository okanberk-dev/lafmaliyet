import "server-only";

import { ArrowLeftRight, Warehouse } from "lucide-react";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { FisAcFormu } from "@/components/magaza/fis-ac-formu";
import { HerGeliste } from "@/components/panel/her-geliste";
import { PageHeader } from "@/components/panel/page-header";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { icDepoMetinleri } from "@/lib/perakende/ic-depo-metin";
import type { FisTuru } from "@/lib/perakende/mal-kabul";
import { fisMetinleri } from "@/lib/perakende/mal-kabul-metin";
import { fisYolu, MAGAZA_DEPOLAR_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { depoSeviyede, numuneSeviyede } from "@/lib/perakende/stok-kasa";
import { can } from "@/lib/roles";
import { ulkeOf } from "@/lib/sube-tipi";
import { bolumSecenekleri } from "@/server/perakende/depo-bolumu";
import { depoSecenekleri } from "@/server/perakende/ic-depo";
import { kasaStokDestegi } from "@/server/perakende/stok-belgesi";
import { bolumNumaralari } from "@/server/perakende/yer-bolumleri";

import { depoKapisi, MagazaKapali, magazaKapisi, stokKisisiOf } from "../sayim/kapi";

/**
 * Mal kabul ya da stok çıkışı aç (KP-49): mal kabulde kaynak, belge numarası, tedarikçi ve not; çıkışta neden ve not. Açmak
 * `stok.say` (personel de açar); çıkışı yalnız yetkili tamamlar. Aynı anda birden çok açık fiş olabilir (sayımdan farklı).
 * Çıkışta "Numune" yalnız kasanın son bildirdiği sözleşme seviyesi 2 ve üstüyse sunulur (S-14). Yer seçimi (giriş ya da çıkış
 * yeri) yalnız İç depolar açık, kasa depoları biliyor (seviye 3) ve etkin depo varken çizilir; yoksa form bugünkü gibi. Seçilen deponun bölümü varsa isteğe bağlı varsayılan bölüm; mal kabulde bölümü olmayan depoda da hazır bölümler seçilir. Depo
 * transferi (Nereden, Nereye) ayrıca İç depolar açıkken; kasa eskiyse form yerine kasanın cümlesi, depo yoksa "önce depo açın".
 * `sorgu`: transferin adresindeki hedef depo ve bölüm (`?hedefDepo=&bolum=`), form bağlantıyla her gelişte onlarla açılır
 */
export function FisAcSayfasi({ tur, sorgu }: { tur: FisTuru; sorgu?: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <Icerik tur={tur} sorgu={sorgu} />
    </Suspense>
  );
}

async function Icerik({ tur, sorgu }: { tur: FisTuru; sorgu?: Promise<Record<string, string | string[] | undefined>> }) {
  const kapi = await magazaKapisi();
  const q = await sorgu;
  const k = tur === "transfer" ? depoKapisi(kapi) : kapi;
  const tm = fisMetinleri(k.dil).tur[tur];
  const yol = fisYolu(tur);
  if (!k.acik)
    return (
      <>
        <PageHeader title={tm.yeni} path={yol} role={k.me.role} dil={k.dil} />
        <MagazaKapali dil={k.dil} neden={k.neden} tur={tur} />
      </>
    );
  const [kasa, depolar] = await Promise.all([kasaStokDestegi(k.sube.id), depoSecenekleri(stokKisisiOf(k.me), k.sube.id)]);
  const depoIds = depolar.map((d) => d.id);
  const [bolumler, numaralar] = await Promise.all([
    bolumSecenekleri(stokKisisiOf(k.me), k.sube.id, depoIds),
    tur === "mal_kabul" && depoIds.length ? bolumNumaralari(stokKisisiOf(k.me), k.sube.id, depoIds) : undefined,
  ]);
  const ilkHedef = depolar.find((d) => String(d.id) === q?.hedefDepo);
  const ilkBolum = ilkHedef && bolumler[ilkHedef.id]?.find((b) => String(b.id) === q?.bolum);
  const baslik = <PageHeader title={tm.yeni} path={yol} role={k.me.role} dil={k.dil} description={k.sube.name} />;
  if (tur === "transfer" && (!depoSeviyede(kasa.seviye) || !depolar.length)) {
    const kasaEski = !depoSeviyede(kasa.seviye);
    const fm = fisMetinleri(k.dil);
    return (
      <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
        <div lang={k.dil}>
          {baslik}
          <EmptyState
            icon={kasaEski ? <ArrowLeftRight size={22} aria-hidden="true" /> : <Warehouse size={22} aria-hidden="true" />}
            title={tm.baslik}
            description={<span data-transfer-kapali={kasaEski ? "kasa_eski" : "depo_yok"}>{kasaEski ? icDepoMetinleri(k.dil).hata.kasa_eski : fm.depoYok}</span>}
            action={
              !kasaEski && can(k.me.role, "stok.onay") ? (
                <ButtonLink href={MAGAZA_DEPOLAR_YOLU} variant="secondary" size="lg">
                  {fm.depolaraGit}
                </ButtonLink>
              ) : undefined
            }
          />
        </div>
      </DilKoku>
    );
  }
  const form = (
    <FisAcFormu tur={tur} sube={k.sube.id} kisiId={k.me.id} dil={k.dil} ulke={ulkeOf(k.sube.country).kod} numune={tur === "cikis" && numuneSeviyede(kasa.seviye)} depolar={depolar} bolumler={bolumler} numaralar={numaralar} ilkHedef={ilkHedef?.id} ilkBolum={ilkBolum?.id} />
  );
  return (
    <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
      <div lang={k.dil}>
        {baslik}
        {ilkHedef ? <HerGeliste>{form}</HerGeliste> : form}
      </div>
    </DilKoku>
  );
}
