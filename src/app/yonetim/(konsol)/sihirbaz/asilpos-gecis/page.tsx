import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { AsilposGecisSihirbazi, type GecisSubesi } from "@/components/konsol-sihirbaz/asilpos-gecis";
import { ButtonLink } from "@/components/ui/button";
import { PageSkeleton } from "@/components/ui/misc";
import { hasFeature } from "@/lib/branch-features";
import { POS_MENU_GROUP } from "@/lib/branch-settings/groups";
import { panelUrl, YONETIM_YOLU } from "@/lib/yonetim-host";
import { sendBranchInstall, updateBranch } from "@/server/actions/branches";
import { requireYonetim } from "@/server/auth/dal";
import { resolveBranchSetting } from "@/server/branch-settings";
import { getDb } from "@/server/db";
import { subeEklemeVerisi } from "@/server/sube-ekleme";
import { subeIslemVerisi } from "@/server/sube-islemleri";

export const metadata: Metadata = { title: "Şubeyi AsilPOS'a geçir" };

/** Kasa anahtarının sorunu (Şube işlemleri › Kasa anahtarı kartının diliyle, kısa) */
const ANAHTAR_SORUNU = {
  missing: "Anahtar yok",
  short: "Anahtar çok kısa",
  same_as_site: "Anahtar sitenin anahtarıyla aynı",
  same_as_other_branch: "Anahtar başka şubeninkiyle aynı",
} as const;

/**
 * Yönetim konsolu › Sihirbazlar › Şubeyi AsilPOS'a geçir (docs/SUBE.md › AsilPOS'a geçiş günü): açık fiziksel şubelerin
 * kontrol listesi verisi (kasa durumu, ilk personel, kasa programı, geçiş günü formu ve kasa anahtarının sorunu Şube
 * işlemleri'nin verisinden; menünün kaynağı şube ayarından). Eylemler var olanlar: sendBranchInstall, updateBranch
 * (kasa programı) ve geçiş günü formu. Sayfa requireYonetim ister
 */
export default function AsilposGecisPage() {
  return (
    <>
      <div className="mb-4">
        <ButtonLink href={YONETIM_YOLU} variant="ghost" size="sm" className="-ml-3.5">
          <ArrowLeft className="size-3.5" aria-hidden /> Genel durum
        </ButtonLink>
      </div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Şubeyi AsilPOS&apos;a geçir</h1>
        <p className="mt-1 max-w-[60ch] text-sm leading-6 text-ink-mute">Kontrol listesiyle güvenli sırada: kasa ve deneme günü, kasa programı, geçiş günü, sonra menü.</p>
      </div>
      <Suspense fallback={<PageSkeleton rows={4} />}>
        <Icerik />
      </Suspense>
    </>
  );
}

async function Icerik() {
  await requireYonetim();
  const db = getDb();
  const veri = await subeEklemeVerisi(db);
  const acik = veri.rows.filter((b) => b.kind === "fiziksel" && b.active);
  const subeler: GecisSubesi[] = await Promise.all(
    acik.map(async (b) => {
      const [islem, menu] = await Promise.all([subeIslemVerisi(b.id, db), resolveBranchSetting(POS_MENU_GROUP, b.id, db)]);
      const problem = islem?.asilpos?.problem ?? null;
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
        anahtarSorunu: problem ? ANAHTAR_SORUNU[problem] : null,
        menuKaynagi: menu.value.kaynak,
      };
    }),
  );
  return <AsilposGecisSihirbazi subeler={subeler} panelSubeAdresi={`${panelUrl()}/panel/subeler`} updateAction={updateBranch} installAction={sendBranchInstall} />;
}
