import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { SubeKapatSihirbazi } from "@/components/konsol-sihirbaz/sube-kapat";
import { ButtonLink } from "@/components/ui/button";
import { PageSkeleton } from "@/components/ui/misc";
import { BRANCH_SETTING_GROUPS } from "@/lib/branch-settings/groups";
import { tekAcikSubesiOlanlar } from "@/lib/yonetici-kapsami";
import { YONETIM_YOLU } from "@/lib/yonetim-host";
import { updateBranch } from "@/server/actions/branches";
import { requireYonetim } from "@/server/auth/dal";
import { branchSettingsCloseError } from "@/server/branch-settings";
import { getDb } from "@/server/db";
import { subeEklemeVerisi } from "@/server/sube-ekleme";
import { yoneticiHesaplariVerisi } from "@/server/yonetici-hesaplari";

export const metadata: Metadata = { title: "Şubeyi kapat" };

/**
 * Yönetim konsolu › Sihirbazlar › Şubeyi kapat (docs/SUBE.md): şube, kapanınca ne olacağı (kasa, site, müdür ve
 * personel hesapları, kayıtlar) ve adla onay; kapatma var olan eylemle (updateBranch: requireAnaAdmin("subeKapatma"),
 * son açık şube ve ayar bağı sunucuda yeniden denetlenir). Hesapların yalnız rolü, durumu ve şubesi istemciye gider.
 * Sayfa requireYonetim ister
 */
export default function SubeKapatPage() {
  return (
    <>
      <div className="mb-4">
        <ButtonLink href={YONETIM_YOLU} variant="ghost" size="sm" className="-ml-3.5">
          <ArrowLeft className="size-3.5" aria-hidden /> Genel durum
        </ButtonLink>
      </div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Şubeyi kapat</h1>
        <p className="mt-1 max-w-[60ch] text-sm leading-6 text-ink-mute">Kapanınca kasaya, siteye ve hesaplara ne olacağını görün, sonra şubenin adını yazarak kapatın.</p>
      </div>
      <Suspense fallback={<PageSkeleton rows={3} />}>
        <Icerik />
      </Suspense>
    </>
  );
}

async function Icerik() {
  const me = await requireYonetim();
  const db = getDb();
  const [veri, hesap] = await Promise.all([subeEklemeVerisi(db), yoneticiHesaplariVerisi(me.id)]);
  const acik = veri.rows.filter((b) => b.active);
  const baglar = await Promise.all(acik.map(async (b) => [b.id, await branchSettingsCloseError(db, b, BRANCH_SETTING_GROUPS)] as const));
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
