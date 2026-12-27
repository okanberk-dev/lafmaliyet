import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { KasaGuncelleSihirbazi } from "@/components/konsol-sihirbaz/kasa-guncelle";
import { SihirbazSayfaBasi } from "@/components/konsol-sihirbaz/sayfa-basi";
import { PageSkeleton } from "@/components/ui/misc";
import { kasaUcuIletisi, kurulumlariEsle } from "@/lib/asilpos/kasa-guncelleme";
import type { Dil } from "@/lib/dil";
import { konsolSihirbazAdlari } from "@/lib/konsol-sihirbaz-adlari-metin";
import { guncellemeSatirlari } from "@/lib/konsol-sihirbazlari";
import { kasaSimdiGuncelle, kasaSurumuSabitle } from "@/server/actions/kasa-guncelleme";
import { kasaListesi } from "@/server/asilpos/kasa-guncelleme";
import { requireYonetim } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";
import { getDb } from "@/server/db";
import { istekDili, sayfaBasligi } from "@/server/dil";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => konsolSihirbazAdlari(dil)["kasa-guncelle"].baslik, "konsol");

/**
 * Yönetim konsolu › Sihirbazlar › Kasaları güncelle (O1): AsilPOS Merkez'in kasaları (Lisans ve güncelleme'deki eşlemeyle
 * aynı: panel şubesiyle eşleşen, şubenin güncel kurulumu), şimdi güncelle ya da sürüm sabitleme; var olan eylemler
 * (kasaSimdiGuncelle, kasaSurumuSabitle: requireAnaAdmin("kasaGuncelleme") ve parola onayı). Sayfa requireYonetim ister.
 * Dile bağlı metin istek anında çizilen bölümde (docs/DIL.md)
 */
export default function KasaGuncellePage() {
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
      <SihirbazSayfaBasi id="kasa-guncelle" dil={dil} />
      <Suspense fallback={<PageSkeleton rows={3} />}>
        <Icerik dil={dil} />
      </Suspense>
    </>
  );
}

async function Icerik({ dil }: { dil: Dil }) {
  await requireYonetim();
  const [r, tum] = await Promise.all([kasaListesi(), listBranches(getDb())]);
  // Eylemle aynı: kasası olan yalnız fiziksel şube, Silinenler'deki hariç (src/server/actions/kasa-guncelleme.ts hedefKasa)
  const subeler = tum.filter((b) => b.kind === "fiziksel" && !b.deletedAt);
  if (!r.ok) {
    return <KasaGuncelleSihirbazi satirlar={[]} enYeni={null} surumler={[]} hata={kasaUcuIletisi(r.error)[dil]} guncelleAction={kasaSimdiGuncelle} sabitleAction={kasaSurumuSabitle} />;
  }
  const ad = new Map(subeler.map((b) => [b.id, b.name]));
  const satirlar = guncellemeSatirlari(
    kurulumlariEsle(r.liste.kurulumlar, subeler)
      // Eşleşmeyen kasa başka işletmenin olabilir: listede yalnız panel şubesiyle eşleşenler
      .filter((e) => e.subeId !== null)
      .map((e) => ({ kurulum: e.kurulum, sube: e.subeId ? (ad.get(e.subeId) ?? e.subeId) : null, eski: e.eski }))
      .sort((a, b) => (a.sube ?? "").localeCompare(b.sube ?? "", "tr") || Number(a.eski) - Number(b.eski)),
    r.liste.enYeni,
    dil,
  );
  return <KasaGuncelleSihirbazi satirlar={satirlar} enYeni={r.liste.enYeni} surumler={r.liste.surumler} hata={null} guncelleAction={kasaSimdiGuncelle} sabitleAction={kasaSurumuSabitle} />;
}
