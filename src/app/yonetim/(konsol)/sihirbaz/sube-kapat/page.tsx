import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { SihirbazSayfaBasi } from "@/components/konsol-sihirbaz/sayfa-basi";
import { SubeKapatSihirbazi } from "@/components/konsol-sihirbaz/sube-kapat";
import { PageSkeleton } from "@/components/ui/misc";
import { BRANCH_SETTING_GROUPS } from "@/lib/branch-settings/groups";
import type { Dil } from "@/lib/dil";
import { cozHata } from "@/lib/dil/hata";
import { konsolSihirbazAdlari } from "@/lib/konsol-sihirbaz-adlari-metin";
import { tekAcikSubesiOlanlar } from "@/lib/yonetici-kapsami";
import { updateBranch } from "@/server/actions/branches";
import { requireYonetim } from "@/server/auth/dal";
import { branchSettingsCloseError } from "@/server/branch-settings";
import { getDb } from "@/server/db";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { subeEklemeVerisi } from "@/server/sube-ekleme";
import { yoneticiHesaplariVerisi } from "@/server/yonetici-hesaplari";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => konsolSihirbazAdlari(dil)["sube-kapat"].baslik, "konsol");

/**
 * Yönetim konsolu › Sihirbazlar › Şubeyi kapat (docs/SUBE.md): şube, kapanınca ne olacağı (kasa, site, müdür ve
 * personel hesapları, kayıtlar) ve adla onay; kapatma var olan eylemle (updateBranch: requireAnaAdmin("subeKapatma"),
 * son açık şube ve ayar bağı sunucuda yeniden denetlenir). Hesapların yalnız rolü, durumu ve şubesi istemciye gider.
 * Sayfa requireYonetim ister. Dile bağlı metin istek anında çizilen bölümde (docs/DIL.md)
 */
export default function SubeKapatPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={3} />}>
      <DilKoku>
        <DilliSayfa />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde, sihirbazın verisi okunurken de görünür */
async function DilliSayfa() {
  const dil = await istekDili();
  return (
    <>
      <SihirbazSayfaBasi id="sube-kapat" dil={dil} />
      <Suspense fallback={<PageSkeleton rows={3} />}>
        <Icerik dil={dil} />
      </Suspense>
    </>
  );
}

async function Icerik({ dil }: { dil: Dil }) {
  const me = await requireYonetim();
  const db = getDb();
  const [veri, hesap] = await Promise.all([subeEklemeVerisi(db), yoneticiHesaplariVerisi(me.id)]);
  const acik = veri.rows.filter((b) => b.active);
  const baglar = await Promise.all(
    acik.map(async (b) => {
      const ret = await branchSettingsCloseError(db, b, BRANCH_SETTING_GROUPS);
      return [b.id, ret ? cozHata(ret, dil) : null] as const;
    }),
  );
  return (
    <SubeKapatSihirbazi
      subeler={veri.rows}
      durum={veri.durum}
      canli={Object.fromEntries(Object.entries(veri.serbest).map(([id, s]) => [id, s.canli]))}
      hesaplar={hesap.adaylar.map((h) => ({ role: h.role, active: h.active, branchId: h.branchId }))}
      girisYapamayacaklar={Object.fromEntries(acik.map((b) => [b.id, tekAcikSubesiOlanlar(hesap.yoneticiler, b.id)]))}
      ayarBagi={Object.fromEntries(baglar)}
      updateAction={updateBranch}
    />
  );
}
