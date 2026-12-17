import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { KasaGuncelleSihirbazi } from "@/components/konsol-sihirbaz/kasa-guncelle";
import { ButtonLink } from "@/components/ui/button";
import { PageSkeleton } from "@/components/ui/misc";
import { kurulumlariEsle } from "@/lib/asilpos/kasa-guncelleme";
import { guncellemeSatirlari } from "@/lib/konsol-sihirbazlari";
import { YONETIM_YOLU } from "@/lib/yonetim-host";
import { kasaSimdiGuncelle, kasaSurumuSabitle } from "@/server/actions/kasa-guncelleme";
import { kasaListesi } from "@/server/asilpos/kasa-guncelleme";
import { requireYonetim } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";
import { getDb } from "@/server/db";

export const metadata: Metadata = { title: "Kasaları güncelle" };

/**
 * Yönetim konsolu › Sihirbazlar › Kasaları güncelle (O1): AsilPOS Merkez'in kasaları (Lisans ve güncelleme'deki eşlemeyle
 * aynı: panel şubesiyle eşleşen, şubenin güncel kurulumu), şimdi güncelle ya da sürüm sabitleme; var olan eylemler
 * (kasaSimdiGuncelle, kasaSurumuSabitle: requireAnaAdmin("kasaGuncelleme") ve parola onayı). Sayfa requireYonetim ister
 */
export default function KasaGuncellePage() {
  return (
    <>
      <div className="mb-4">
        <ButtonLink href={YONETIM_YOLU} variant="ghost" size="sm" className="-ml-3.5">
          <ArrowLeft className="size-3.5" aria-hidden /> Genel durum
        </ButtonLink>
      </div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Kasaları güncelle</h1>
        <p className="mt-1 max-w-[60ch] text-sm leading-6 text-ink-mute">Kasaları seçin, kasadaki ve kanaldaki sürümü görün, güncellemeyi ya da sürüm sabitlemeyi tek seferde gönderin.</p>
      </div>
      <Suspense fallback={<PageSkeleton rows={3} />}>
        <Icerik />
      </Suspense>
    </>
  );
}

async function Icerik() {
  await requireYonetim();
  const [r, tum] = await Promise.all([kasaListesi(), listBranches(getDb())]);
  // Eylemle aynı: kasası olan yalnız fiziksel şube, Silinenler'deki hariç (src/server/actions/kasa-guncelleme.ts hedefKasa)
  const subeler = tum.filter((b) => b.kind === "fiziksel" && !b.deletedAt);
  if (!r.ok) {
    return <KasaGuncelleSihirbazi satirlar={[]} enYeni={null} surumler={[]} hata={r.error} guncelleAction={kasaSimdiGuncelle} sabitleAction={kasaSurumuSabitle} />;
  }
  const ad = new Map(subeler.map((b) => [b.id, b.name]));
  const satirlar = guncellemeSatirlari(
    kurulumlariEsle(r.liste.kurulumlar, subeler)
      // Eşleşmeyen kasa başka işletmenin olabilir: listede yalnız panel şubesiyle eşleşenler
      .filter((e) => e.subeId !== null)
      .map((e) => ({ kurulum: e.kurulum, sube: e.subeId ? (ad.get(e.subeId) ?? e.subeId) : null, eski: e.eski }))
      .sort((a, b) => (a.sube ?? "").localeCompare(b.sube ?? "", "tr") || Number(a.eski) - Number(b.eski)),
    r.liste.enYeni,
  );
  return <KasaGuncelleSihirbazi satirlar={satirlar} enYeni={r.liste.enYeni} surumler={r.liste.surumler} hata={null} guncelleAction={kasaSimdiGuncelle} sabitleAction={kasaSurumuSabitle} />;
}
