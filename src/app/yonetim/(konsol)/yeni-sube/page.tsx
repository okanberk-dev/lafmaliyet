import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { sihirbazMetin } from "@/components/sube-sihirbazi/sihirbaz-metin";
import { SubeSihirbazi } from "@/components/sube-sihirbazi/sube-sihirbazi";
import { ButtonLink } from "@/components/ui/button";
import { PageSkeleton } from "@/components/ui/misc";
import { anaAdminEmail } from "@/lib/asil-yonetici";
import { konsolSihirbazAdlari } from "@/lib/konsol-sihirbaz-adlari-metin";
import { KONSOL_SUBELER_YOLU } from "@/lib/yonetim-host";
import { konsolMetin } from "@/lib/yonetim-metin";
import { createBranch } from "@/server/actions/branches";
import { requireYonetim } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";
import { istekDili, sayfaBasligi } from "@/server/dil";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => konsolSihirbazAdlari(dil)["yeni-sube"].baslik, "konsol");

/**
 * Yönetim konsolu › Şubeler ve kasalar › Yeni şube (KP-42; docs/SUBE.md › Şube ekleme): şube açma sihirbazı. Tip, ülke
 * ve dil, kimlik ve fiş, özellikler, sahiplik, kasa ve ilk personel, gözden geçir; bitirince bugünkü eylem (createBranch:
 * requireAnaAdmin, yalnız konsol oturumu). Online kanal ve hızlı açılış Şubeler ve kasalar'ın "Hızlı ekle" formunda.
 * Adres /yonetim/sube/yeni değil: "yeni" geçerli bir şube kimliğidir. Sayfa requireYonetim ister. Dile bağlı metin istek
 * anında çizilen bölümde (docs/DIL.md)
 */
export default function YeniSubePage() {
  return (
    <Suspense fallback={<PageSkeleton rows={4} />}>
      <DilKoku>
        <DilliSayfa />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde, şubeler okunurken de görünür */
async function DilliSayfa() {
  const dil = await istekDili();
  return (
    <>
      <div className="mb-4">
        <ButtonLink href={KONSOL_SUBELER_YOLU} variant="ghost" size="sm" className="-ml-3.5">
          <ArrowLeft className="size-3.5" aria-hidden /> {konsolMetin(dil).sekme.subeler.ad}
        </ButtonLink>
      </div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{konsolSihirbazAdlari(dil)["yeni-sube"].baslik}</h1>
        <p className="mt-1 max-w-[60ch] text-sm leading-6 text-ink-mute">{sihirbazMetin(dil).sayfaAciklama}</p>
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
