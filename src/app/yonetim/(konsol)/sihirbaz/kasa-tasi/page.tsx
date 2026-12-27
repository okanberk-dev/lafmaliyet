import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { KasaTasiSihirbazi, type KasaBaglantisi } from "@/components/konsol-sihirbaz/kasa-tasi";
import { SihirbazSayfaBasi } from "@/components/konsol-sihirbaz/sayfa-basi";
import { PageSkeleton } from "@/components/ui/misc";
import { kasaUcuIletisi, kurulumlariEsle } from "@/lib/asilpos/kasa-guncelleme";
import type { Dil } from "@/lib/dil";
import { konsolSihirbazAdlari } from "@/lib/konsol-sihirbaz-adlari-metin";
import { releaseBranchTill, sendBranchInstall } from "@/server/actions/branches";
import { kasaListesi } from "@/server/asilpos/kasa-guncelleme";
import { requireYonetim } from "@/server/auth/dal";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { subeEklemeVerisi } from "@/server/sube-ekleme";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => konsolSihirbazAdlari(dil)["kasa-tasi"].baslik, "konsol");

/**
 * Yönetim konsolu › Sihirbazlar › Kasayı yeni bilgisayara taşı (docs/ASILPOS.md › Kasa açılışı, › Kasayı serbest bırak):
 * eski kasayı durdurma (releaseBranchTill: requireAnaAdmin, şubenin adı ve parola onayı) ve yeni bilgisayara kurulum
 * bağlantısı (sendBranchInstall: requireAnaAdmin). Kasanın bağlantısı AsilPOS Uzaktan'ın kasa listesinden (şubenin güncel
 * kurulumu); Uzaktan'a ulaşılamazsa yalnız o satır nedenini söyler. Sayfa requireYonetim ister. Dile bağlı
 * metin istek anında çizilen bölümde (docs/DIL.md)
 */
export default function KasaTasiPage() {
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
      <SihirbazSayfaBasi id="kasa-tasi" dil={dil} />
      <Suspense fallback={<PageSkeleton rows={4} />}>
        <Icerik dil={dil} />
      </Suspense>
    </>
  );
}

async function Icerik({ dil }: { dil: Dil }) {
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
      uzaktanHatasi={uzaktan.ok ? null : kasaUcuIletisi(uzaktan.error)[dil]}
      girisHesabi={veri.girisHesabi}
      releaseAction={releaseBranchTill}
      installAction={sendBranchInstall}
    />
  );
}
