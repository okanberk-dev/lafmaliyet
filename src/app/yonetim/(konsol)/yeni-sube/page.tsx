import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { SubeSihirbazi } from "@/components/sube-sihirbazi/sube-sihirbazi";
import { ButtonLink } from "@/components/ui/button";
import { PageSkeleton } from "@/components/ui/misc";
import { anaAdminEmail } from "@/lib/asil-yonetici";
import { KONSOL_SUBELER_YOLU } from "@/lib/yonetim-host";
import { createBranch } from "@/server/actions/branches";
import { requireYonetim } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";

export const metadata: Metadata = { title: "Yeni şube" };

/**
 * Yönetim konsolu › Şubeler ve kasalar › Yeni şube (KP-42; docs/SUBE.md › Şube ekleme): şube açma sihirbazı. Tip, ülke
 * ve dil, kimlik ve fiş, özellikler, sahiplik, kasa ve ilk personel, gözden geçir; bitirince bugünkü eylem (createBranch:
 * requireAnaAdmin, yalnız konsol oturumu). Online kanal ve hızlı açılış Şubeler ve kasalar'ın "Hızlı ekle" formunda.
 * Adres /yonetim/sube/yeni değil: "yeni" geçerli bir şube kimliğidir. Sayfa requireYonetim ister
 */
export default function YeniSubePage() {
  return (
    <>
      <div className="mb-4">
        <ButtonLink href={KONSOL_SUBELER_YOLU} variant="ghost" size="sm" className="-ml-3.5">
          <ArrowLeft className="size-3.5" aria-hidden /> Şubeler ve kasalar
        </ButtonLink>
      </div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Yeni şube</h1>
        <p className="mt-1 max-w-[60ch] text-sm leading-6 text-ink-mute">Yedi kısa adımda şubeyi açın: tipini seçin, ülkesini ve dilini, fişini, özelliklerini ve kasasını ayarlayın.</p>
      </div>
      <Suspense fallback={<PageSkeleton rows={4} />}>
        <Icerik />
      </Suspense>
    </>
  );
}

async function Icerik() {
  await requireYonetim();
  const rows = await listBranches();
  return <SubeSihirbazi rows={rows} girisHesabi={anaAdminEmail()} createAction={createBranch} />;
}
