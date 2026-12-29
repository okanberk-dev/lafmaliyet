import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { UrunBulEkrani } from "@/components/magaza/urun-bul-ekrani";
import { PageHeader } from "@/components/panel/page-header";
import { PageSkeleton } from "@/components/ui/misc";
import { MAGAZA_URUN_BUL_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { urunMetinleri } from "@/lib/perakende/urun-metin";
import { can } from "@/lib/roles";
import { selectedBranchRow } from "@/server/branch-scope";
import { hazirBaslik } from "@/server/dil";
import { urunSayfaBasligi } from "@/server/magaza-basligi";
import { yerDepolari } from "@/server/perakende/raf-kaydi";

import { UrunKapali, urunKapisi } from "../urunler/ortak";

/** Sekme başlığı şubenin dilinde ("Find product" / "Ürün bul") */
export async function generateMetadata(): Promise<Metadata> {
  return hazirBaslik(await urunSayfaBasligi(await selectedBranchRow().catch(() => null), "bul"));
}

/**
 * Ürün bul (KP-23): rafta okut, fiyatı, çeşitleri ve son bilinen stoğu gör. Kapı `stok.say` (personel, müdür, yönetici;
 * katalog.yonet'in rolleri de içinde). Personel düzenleyemez; alış maliyeti hiç kimseye gösterilmez; kör sayımda adet yok
 */
export default function UrunBulPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={4} />}>
      <Icerik />
    </Suspense>
  );
}

async function Icerik() {
  const k = await urunKapisi("stok.say");
  if (!k.acik) {
    const m = urunMetinleri(k.dil);
    return (
      <>
        <PageHeader title={m.urunBul} path={MAGAZA_URUN_BUL_YOLU} role={k.me.role} dil={k.dil} />
        <UrunKapali dil={k.dil} neden={k.neden} bul />
      </>
    );
  }
  const m = urunMetinleri(k.b.dil);
  const depolar = await yerDepolari(k.sube.id);
  return (
    <DilKoku dil={k.b.dil} saatDilimi={k.b.saatDilimi}>
      <div lang={k.b.dil} className="max-w-2xl">
        <PageHeader title={m.urunBul} path={MAGAZA_URUN_BUL_YOLU} role={k.me.role} dil={k.b.dil} description={m.bulAciklama} />
        <UrunBulEkrani subeId={k.sube.id} kisiId={k.me.id} b={k.b} katalogYonet={can(k.me.role, "katalog.yonet")} okuyucu={k.okuyucu} kdvKodlu={k.vergi.kodlu} depolar={depolar} />
      </div>
    </DilKoku>
  );
}
