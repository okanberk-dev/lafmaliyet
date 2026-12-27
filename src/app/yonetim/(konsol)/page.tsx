import { Plus } from "lucide-react";
import type { Metadata } from "next";
import { cache, Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { ButtonLink } from "@/components/ui/button";
import { PageSkeleton } from "@/components/ui/misc";
import { genelDurum } from "@/lib/konsol-durum";
import { konsolDurumMetin } from "@/lib/konsol-durum-metin";
import { konsolSihirbazAdlari } from "@/lib/konsol-sihirbaz-adlari-metin";
import { KONSOL_YENI_SUBE_YOLU } from "@/lib/yonetim-host";
import { konsolMetin } from "@/lib/yonetim-metin";
import { kasaListesi } from "@/server/asilpos/kasa-guncelleme";
import { requireYonetim } from "@/server/auth/dal";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { subeEklemeVerisi } from "@/server/sube-ekleme";
import { yoneticiHesaplariVerisi } from "@/server/yonetici-hesaplari";

import { DikkatListesi, ListeIskeleti, Ozet, OzetIskeleti, Sihirbazlar, SubeKartlari } from "./genel-durum";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => konsolMetin(dil).sekme.genel.ad, "konsol");

/**
 * Konsol › Genel durum (/yonetim; konsolun girişi; docs/planlar/yonetim-konsolu.md › 10 Aralık 2026): kaç kasa
 * çevrimiçi, açık şube, kanalın son sürümü, yönetici sayısı, "Dikkat isteyenler", şube kartları ve Sihirbazlar. Yeni veri
 * yok: konsolun üç bölümünün okuduğu işlevler (Şubeler ve kasalar: subeEklemeVerisi; Yöneticiler: yoneticiHesaplariVerisi;
 * Lisans ve güncelleme: kasaListesi) birlikte okunur, özet saf işlevde (src/lib/konsol-durum.ts). Üç kaynak aynı istekte
 * bir kez okunur (cache; oturum denetimi requireYonetim aynı işlevde, veriden önce: layout sayfa geçişinde yeniden koşmaz)
 * ve bölümler ayrı Suspense'te akar; Sihirbazlar veri beklemez. Dile bağlı metin istek anında çizilen bölümde (docs/DIL.md)
 */
export default function GenelDurumPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DilKoku>
        <DilliSayfa />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık ve Sihirbazlar kişinin dilinde, bölümler okunurken de görünür */
async function DilliSayfa() {
  const dil = await istekDili();
  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 flex-1 basis-80">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{konsolMetin(dil).sekme.genel.ad}</h1>
          <p className="mt-1 max-w-[64ch] text-sm leading-6 text-ink-mute">{konsolDurumMetin(dil).aciklama}</p>
        </div>
        <ButtonLink href={KONSOL_YENI_SUBE_YOLU} variant="primary" className="max-sm:w-full">
          <Plus className="size-4" aria-hidden="true" /> {konsolSihirbazAdlari(dil)["yeni-sube"].baslik}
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
          <Sihirbazlar dil={dil} />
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
  const dil = await istekDili();
  const d = genelDurum(
    {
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
    },
    dil,
  );
  return { d, dil };
});

async function OzetBolumu() {
  const { d, dil } = await durumOku();
  return <Ozet d={d} dil={dil} />;
}

async function DikkatBolumu() {
  const { d, dil } = await durumOku();
  return <DikkatListesi maddeler={d.dikkat} dil={dil} />;
}

async function SubelerBolumu() {
  const { d, dil } = await durumOku();
  return <SubeKartlari kartlar={d.subeKartlari} dil={dil} />;
}
