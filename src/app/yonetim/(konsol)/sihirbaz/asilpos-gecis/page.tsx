import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { AsilposGecisSihirbazi, type GecisSubesi } from "@/components/konsol-sihirbaz/asilpos-gecis";
import { SihirbazSayfaBasi } from "@/components/konsol-sihirbaz/sayfa-basi";
import { PageSkeleton } from "@/components/ui/misc";
import { hasFeature } from "@/lib/branch-features";
import { POS_MENU_GROUP } from "@/lib/branch-settings/groups";
import type { Dil } from "@/lib/dil";
import { konsolSihirbazAdlari } from "@/lib/konsol-sihirbaz-adlari-metin";
import { panelUrl } from "@/lib/yonetim-host";
import { sendBranchInstall, updateBranch } from "@/server/actions/branches";
import { requireYonetim } from "@/server/auth/dal";
import { resolveBranchSetting } from "@/server/branch-settings";
import { getDb } from "@/server/db";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { subeEklemeVerisi } from "@/server/sube-ekleme";
import { subeIslemVerisi } from "@/server/sube-islemleri";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => konsolSihirbazAdlari(dil)["asilpos-gecis"].baslik, "konsol");

/**
 * Yönetim konsolu › Sihirbazlar › Şubeyi AsilPOS'a geçir (docs/SUBE.md › AsilPOS'a geçiş günü): açık fiziksel şubelerin
 * kontrol listesi verisi (kasa durumu, ilk personel, kasa programı, geçiş günü formu ve kasa anahtarının sorunu Şube
 * işlemleri'nin verisinden; menünün kaynağı şube ayarından). Eylemler var olanlar: sendBranchInstall, updateBranch
 * (kasa programı) ve geçiş günü formu. Sayfa requireYonetim ister. Dile bağlı metin istek anında çizilen bölümde
 * (docs/DIL.md)
 */
export default function AsilposGecisPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={4} />}>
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
      <SihirbazSayfaBasi id="asilpos-gecis" dil={dil} />
      <Suspense fallback={<PageSkeleton rows={4} />}>
        <Icerik dil={dil} />
      </Suspense>
    </>
  );
}

async function Icerik({ dil }: { dil: Dil }) {
  await requireYonetim();
  const db = getDb();
  const veri = await subeEklemeVerisi(db);
  const acik = veri.rows.filter((b) => b.kind === "fiziksel" && b.active);
  const subeler: GecisSubesi[] = await Promise.all(
    acik.map(async (b) => {
      const [islem, menu] = await Promise.all([subeIslemVerisi(b.id, db, new Date(), dil), resolveBranchSetting(POS_MENU_GROUP, b.id, db)]);
      return {
        id: b.id,
        name: b.name,
        active: b.active,
        kind: b.kind,
        posSource: b.posSource,
        site: hasFeature(b, "site"),
        kasa: veri.durum[b.id] ?? { durum: "yok" },
        personel: veri.personel[b.id] ?? "yok",
        email: veri.emails[b.id] ?? null,
        canli: islem?.canli ?? false,
        gecis: islem?.gecis ?? null,
        anahtarSorunu: islem?.asilpos?.problem ?? null,
        menuKaynagi: menu.value.kaynak,
      };
    }),
  );
  return <AsilposGecisSihirbazi subeler={subeler} panelSubeAdresi={`${panelUrl()}/panel/subeler`} updateAction={updateBranch} installAction={sendBranchInstall} />;
}
