import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { KasaTasiSihirbazi, type KasaBaglantisi } from "@/components/konsol-sihirbaz/kasa-tasi";
import { ButtonLink } from "@/components/ui/button";
import { PageSkeleton } from "@/components/ui/misc";
import { kurulumlariEsle } from "@/lib/asilpos/kasa-guncelleme";
import { YONETIM_YOLU } from "@/lib/yonetim-host";
import { releaseBranchTill, sendBranchInstall } from "@/server/actions/branches";
import { kasaListesi } from "@/server/asilpos/kasa-guncelleme";
import { requireYonetim } from "@/server/auth/dal";
import { subeEklemeVerisi } from "@/server/sube-ekleme";

export const metadata: Metadata = { title: "Kasayı yeni bilgisayara taşı" };

/**
 * Yönetim konsolu › Sihirbazlar › Kasayı yeni bilgisayara taşı (docs/ASILPOS.md › Kasa açılışı, › Kasayı serbest bırak):
 * eski kasayı durdurma (releaseBranchTill: requireAnaAdmin, şubenin adı ve parola onayı) ve yeni bilgisayara kurulum
 * bağlantısı (sendBranchInstall: requireAnaAdmin). Kasanın bağlantısı AsilPOS Uzaktan'ın kasa listesinden (şubenin güncel
 * kurulumu); Uzaktan'a ulaşılamazsa yalnız o satır nedenini söyler. Sayfa requireYonetim ister
 */
export default function KasaTasiPage() {
  return (
    <>
      <div className="mb-4">
        <ButtonLink href={YONETIM_YOLU} variant="ghost" size="sm" className="-ml-3.5">
          <ArrowLeft className="size-3.5" aria-hidden /> Genel durum
        </ButtonLink>
      </div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Kasayı yeni bilgisayara taşı</h1>
        <p className="mt-1 max-w-[60ch] text-sm leading-6 text-ink-mute">Eski bilgisayarı durdurun, yenisine kurulum bağlantısı gönderin ve kasanın bağlandığını görün.</p>
      </div>
      <Suspense fallback={<PageSkeleton rows={4} />}>
        <Icerik />
      </Suspense>
    </>
  );
}

async function Icerik() {
  await requireYonetim();
  const [veri, uzaktan] = await Promise.all([subeEklemeVerisi(), kasaListesi()]);
  const subeler = veri.rows.filter((b) => b.kind === "fiziksel" && b.active).map((b) => ({ id: b.id, name: b.name }));
  const baglanti: Record<string, KasaBaglantisi> = {};
  if (uzaktan.ok) {
    for (const e of kurulumlariEsle(uzaktan.liste.kurulumlar, veri.rows)) {
      if (!e.subeId || e.eski) continue;
      baglanti[e.subeId] = { online: e.kurulum.online, lastSeen: e.kurulum.lastSeen ?? null, surum: e.kurulum.surum ?? null };
    }
  }
  return (
    <KasaTasiSihirbazi
      subeler={subeler}
      durum={veri.durum}
      emails={veri.emails}
      serbest={veri.serbest}
      baglanti={baglanti}
      uzaktanHatasi={uzaktan.ok ? null : uzaktan.error}
      girisHesabi={veri.girisHesabi}
      releaseAction={releaseBranchTill}
      installAction={sendBranchInstall}
    />
  );
}
