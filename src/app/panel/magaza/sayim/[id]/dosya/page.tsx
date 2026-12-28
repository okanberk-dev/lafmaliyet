import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { Uyari } from "@/components/magaza/sayim-bitir";
import { SayimDosyaEkrani } from "@/components/magaza/sayim-dosyasi";
import { PageHeader } from "@/components/panel/page-header";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { MAGAZA_SAYIM_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { sayimDurumSozu } from "@/lib/perakende/mal-kabul-metin";
import { sayimDosyaMetinleri } from "@/lib/perakende/sayim-dosya-metin";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import { saatDilimiOf } from "@/lib/perakende/urun-ekrani";
import { selectedBranchRow } from "@/server/branch-scope";
import { hazirBaslik } from "@/server/dil";
import { sayimDosyaSayfaBasligi } from "@/server/magaza-basligi";
import { sayimDosyalari } from "@/server/perakende/sayim-dosya";
import { sayimBasligi, sayimSonrasi, type SayimBasligi } from "@/server/perakende/stok-belgesi";
import { UserError } from "@/server/user-error";

import { MagazaKapali, magazaKapisi, stokKisisiOf } from "../../kapi";

/** Önizleme ve yükleme 3.500 satırda bir saniyenin altında; sayfanın sunucu eylemleri de bu sınırı alır (KP-21'in sınırı) */
export const maxDuration = 60;

/** Sekme başlığı şubenin dilinde ("Load counts from a file" / "Dosyadan sayım yükle") */
export async function generateMetadata(): Promise<Metadata> {
  return hazirBaslik(await sayimDosyaSayfaBasligi(await selectedBranchRow().catch(() => null)));
}

/**
 * Dosyadan açılış sayımı (KP-48c; docs/MAGAZA-STOK.md › Dosyadan açılış sayımı): şablonu indir, dosyayı seç, önizle, sorunlu
 * satırları atlayıp yükle, gerekirse dosyayı geri al. Kapı sayım sayfalarınınki (`stok.onay`: yönetici ve müdür; personel kendi
 * ana ekranına döner; kafe şubesinde ve "Tümü"de tek cümle, mağaza tablolarına inilmez). Yalnız açılış sayımında; yükleme ve
 * geri alma yalnız sayım sürerken (bitmiş sayımda yüklenmiş dosyalar okunur). Menüye, palete, Yardım'a ve asistana girmez:
 * sayım ekranının "Load counts from a file" bağlantısıyla açılır. Kör sayım: sayfa beklenen, fark, stok, maliyet ve fiyat
 * taşımaz
 */
export default function SayimDosyaPage({ params }: PageProps<"/panel/magaza/sayim/[id]/dosya">) {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <Icerik params={params} />
    </Suspense>
  );
}

async function Icerik({ params }: { params: Promise<{ id: string }> }) {
  const [k, { id }] = await Promise.all([magazaKapisi("stok.onay"), params]);
  const m = sayimDosyaMetinleri(k.dil).ekran;
  if (!k.acik)
    return (
      <>
        <PageHeader title={m.baslik} path={MAGAZA_SAYIM_YOLU} role={k.me.role} dil={k.dil} />
        <MagazaKapali dil={k.dil} neden={k.neden} />
      </>
    );
  const sm = sayimMetinleri(k.dil);
  const kisi = stokKisisiOf(k.me);
  let belge: SayimBasligi;
  try {
    belge = await sayimBasligi(kisi, /^\d{1,10}$/.test(id) ? Number(id) : 0, k.sube.id);
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    return (
      <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
        <div lang={k.dil}>
          <Geri href={MAGAZA_SAYIM_YOLU} metin={sm.sayimlar} />
          <EmptyState title={sm.belgeYok} />
        </div>
      </DilKoku>
    );
  }
  const sayimYolu = `${MAGAZA_SAYIM_YOLU}/${belge.id}`;
  // Sayfa yalnız yetkilide açılır (magazaKapisi "stok.onay"): denemede uygulanan sayım listedeki sözle
  const egitim = belge.durum === "uygulandi" ? (await sayimSonrasi(kisi, belge.id, k.sube.id)).yetkili?.egitim : null;
  const baslik = (
    <>
      <Geri href={sayimYolu} metin={m.sayimaDon} />
      <PageHeader title={m.baslik} path={MAGAZA_SAYIM_YOLU} role={k.me.role} dil={k.dil} description={[sm.belgeAdi(belge.id), belge.acilis ? sm.acilis : null, sayimDurumSozu(k.dil, belge.durum, { yetkili: true, egitim }).metin].filter(Boolean).join(" · ")} />
    </>
  );
  if (!belge.acilis)
    return (
      <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
        <div lang={k.dil}>
          {baslik}
          <Uyari ton="warn">{m.acilisDegil}</Uyari>
        </div>
      </DilKoku>
    );
  const dosyalar = await sayimDosyalari(kisi, k.sube.id, belge.id);
  return (
    <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
      <div lang={k.dil}>
        {baslik}
        <SayimDosyaEkrani
          subeId={k.sube.id}
          belgeId={belge.id}
          dil={k.dil}
          yerel={k.yerel}
          saatDilimi={saatDilimiOf(k.sube.country)}
          acik={belge.durum === "sayiliyor"}
          dosyalar={dosyalar}
        />
      </div>
    </DilKoku>
  );
}

function Geri({ href, metin }: { href: string; metin: string }) {
  return (
    <Link href={href} className="-ml-2 mb-2 inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-sm text-ink-mute hover:text-ink">
      <ChevronLeft size={16} aria-hidden="true" />
      {metin}
    </Link>
  );
}
