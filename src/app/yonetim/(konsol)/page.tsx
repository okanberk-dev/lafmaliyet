import { Plus } from "lucide-react";
import type { Metadata } from "next";
import { cache, Suspense } from "react";

import { ButtonLink } from "@/components/ui/button";
import { genelDurum } from "@/lib/konsol-durum";
import { KONSOL_YENI_SUBE_YOLU } from "@/lib/yonetim-host";
import { kasaListesi } from "@/server/asilpos/kasa-guncelleme";
import { requireYonetim } from "@/server/auth/dal";
import { subeEklemeVerisi } from "@/server/sube-ekleme";
import { yoneticiHesaplariVerisi } from "@/server/yonetici-hesaplari";

import { DikkatListesi, ListeIskeleti, Ozet, OzetIskeleti, Sihirbazlar, SubeKartlari } from "./genel-durum";

export const metadata: Metadata = { title: "Genel durum" };

/**
 * Konsol › Genel durum (/yonetim; konsolun girişi; docs/planlar/yonetim-konsolu.md › 10 Aralık 2026): kaç kasa
 * çevrimiçi, açık şube, kanalın son sürümü, yönetici sayısı, "Dikkat isteyenler", şube kartları ve Sihirbazlar. Yeni veri
 * yok: konsolun üç bölümünün okuduğu işlevler (Şubeler ve kasalar: subeEklemeVerisi; Yöneticiler: yoneticiHesaplariVerisi;
 * Lisans ve güncelleme: kasaListesi) birlikte okunur, özet saf işlevde (src/lib/konsol-durum.ts). Üç kaynak aynı istekte
 * bir kez okunur (cache; oturum denetimi requireYonetim aynı işlevde, veriden önce: layout sayfa geçişinde yeniden koşmaz)
 * ve bölümler ayrı Suspense'te akar; Sihirbazlar veri beklemez
 */
export default function GenelDurumPage() {
  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 flex-1 basis-80">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Genel durum</h1>
          <p className="mt-1 max-w-[64ch] text-sm leading-6 text-ink-mute">Kasaların, şubelerin ve yönetici hesaplarının bugünkü hâli; bir şey eksikse nereden düzeltileceği.</p>
        </div>
        <ButtonLink href={KONSOL_YENI_SUBE_YOLU} variant="primary" className="max-sm:w-full">
          <Plus className="size-4" aria-hidden="true" /> Yeni şube
        </ButtonLink>
      </div>
      <div className="flex flex-col gap-5">
        <Suspense fallback={<OzetIskeleti />}>
          <OzetBolumu />
        </Suspense>
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Suspense fallback={<ListeIskeleti />}>
            <DikkatBolumu />
          </Suspense>
          <Sihirbazlar />
        </div>
        <Suspense fallback={<ListeIskeleti satir={2} />}>
          <SubelerBolumu />
        </Suspense>
      </div>
    </>
  );
}

/** Oturum denetimi ve üç kaynak birlikte, istek başına bir kez (bölümler aynı sonucu paylaşır) */
const durumOku = cache(async () => {
  const me = await requireYonetim();
  const [sube, yonetici, uzaktan] = await Promise.all([subeEklemeVerisi(), yoneticiHesaplariVerisi(me.id), kasaListesi()]);
  return genelDurum({
    now: Date.now(),
    meId: me.id,
    subeler: sube.rows,
    kasa: sube.durum,
    gecisGunleri: sube.gecisGunleri,
    personel: sube.personel,
    yoneticiler: yonetici.yoneticiler,
    benim: yonetici.benim,
    eposta: yonetici.emailConfigured,
    uzaktan: uzaktan.ok ? { ok: true, kurulumlar: uzaktan.liste.kurulumlar, enYeni: uzaktan.liste.enYeni } : uzaktan,
  });
});

async function OzetBolumu() {
  return <Ozet d={await durumOku()} />;
}

async function DikkatBolumu() {
  return <DikkatListesi maddeler={(await durumOku()).dikkat} />;
}

async function SubelerBolumu() {
  return <SubeKartlari kartlar={(await durumOku()).subeKartlari} />;
}
