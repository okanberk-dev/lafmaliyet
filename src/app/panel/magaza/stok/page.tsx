import { Boxes } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { DenemeUyarisi } from "@/components/magaza/deneme-uyarisi";
import { StokOzetiEkrani } from "@/components/magaza/stok-ozeti-ekrani";
import { StokOzetiIndir } from "@/components/magaza/stok-ozeti-indir";
import { PageHeader } from "@/components/panel/page-header";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { bolumSorgusu, bolumSorgusuOku } from "@/lib/perakende/depo-bolumu";
import { yerSorgusu, yerSorgusuOku } from "@/lib/perakende/ic-depo";
import { MAGAZA_STOK_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { stokOzetiMetinleri } from "@/lib/perakende/stok-ozeti-metin";
import { STOK_ARAMA_EN_COK, stokSuzgeciOf } from "@/lib/perakende/stok-ozeti";
import { saatDilimiOf, sayfaOf } from "@/lib/perakende/urun-ekrani";
import { can } from "@/lib/roles";
import { ulkeOf } from "@/lib/sube-tipi";
import { selectedBranchRow } from "@/server/branch-scope";
import { hazirBaslik } from "@/server/dil";
import { stokOzetiSayfaBasligi } from "@/server/magaza-basligi";
import { denemeUyarisiOku } from "@/server/perakende/deneme-uyarisi";
import { stokOzetiEkrani } from "@/server/perakende/stok-ozeti";
import { UserError } from "@/server/user-error";

import { magazaKapisi, stokKisisiOf } from "../sayim/kapi";

/** Sekme başlığı şubenin dilinde ("Stock summary" / "Stok özeti") */
export async function generateMetadata(): Promise<Metadata> {
  return hazirBaslik(await stokOzetiSayfaBasligi(await selectedBranchRow().catch(() => null)));
}

/**
 * Mağazanın Stok özeti ekranı (KP-24a; docs/MAGAZA-STOK.md › Stok özeti ekranı): kasanın son stok özetinden kalan, tükenen ve
 * eksiye düşen ürünler; kasanın özeti en son ne zaman gönderdiği, son sayım ve açılış sayımı. Süzgeç (tümü, az kalan, tükenen, eksi),
 * arama ve 50'lik sayfa sunucuda. Kapı `stok.onay` (yönetici, müdür; personel kendi ana ekranına döner: kör sayım). Stoğun
 * para değeri yalnız yöneticide (veri katmanı müdüre hiç döndürmez). Deneme kipinin özeti ayrı sekmede (`?ozet=deneme`).
 * Kasa denemedeyken denemeyi bitirmeden beklemeyi söyleyen uyarı (denemeUyarisiOku).
 * Kafede, "Tümü"de, stoğu kapalı mağazada ve şubesiz kişide veri katmanına inmeden tek cümlelik boş durum. Başlıkta "Listeyi
 * indir" (özet varken ve süzgeçte ürün varken): aynı süzgeç, arama, yer, bölüm ve sekmeyle bütün satırlar, .xlsx (eylem
 * src/server/actions/magaza-stok-ozeti.ts; değer ve maliyet sütunları yalnız yöneticinin dosyasında)
 */
export default function MagazaStokPage({ searchParams }: PageProps<"/panel/magaza/stok">) {
  return (
    <Suspense fallback={<PageSkeleton rows={8} />}>
      <Icerik searchParams={searchParams} />
    </Suspense>
  );
}

const ilk = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function Icerik({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [k, sp] = await Promise.all([magazaKapisi("stok.onay"), searchParams]);
  const m = stokOzetiMetinleri(k.dil);
  if (!k.acik) {
    const metin = k.neden === "tumu" ? m.tumuSecili : k.neden === "kafe" ? m.kafeSubesi : k.neden === "subesiz" ? m.subesiz : m.stokKapali;
    return (
      <>
        <PageHeader title={m.baslik} path={MAGAZA_STOK_YOLU} role={k.me.role} dil={k.dil} />
        <EmptyState icon={<Boxes size={22} aria-hidden="true" />} title={m.baslik} description={metin} />
      </>
    );
  }
  const q = (ilk(sp.q) ?? "").slice(0, STOK_ARAMA_EN_COK);
  const suzgec = stokSuzgeciOf(ilk(sp.durum));
  const deneme = ilk(sp.ozet) === "deneme";
  let veri: Awaited<ReturnType<typeof stokOzetiEkrani>> | null = null;
  let hata: string | null = null;
  try {
    veri = await stokOzetiEkrani(stokKisisiOf(k.me), k.sube.id, { suzgec, arama: q, sayfa: sayfaOf(ilk(sp.sayfa)), deneme, yer: yerSorgusuOku(ilk(sp.yer)), bolum: bolumSorgusuOku(ilk(sp.bolum)) });
  } catch (e) {
    // Veri katmanının kapısı (başka şube, kapalı stok): sayfanın kapısı bunları zaten süzer; yine de hata sayfası yerine cümle
    if (!(e instanceof UserError)) throw e;
    hata = k.dil === "en" ? m.acilamadi : e.message;
  }
  if (!veri)
    return (
      <>
        <PageHeader title={m.baslik} path={MAGAZA_STOK_YOLU} role={k.me.role} dil={k.dil} />
        <EmptyState icon={<Boxes size={22} aria-hidden="true" />} title={m.baslik} description={hata ?? m.acilamadi} />
      </>
    );
  const uyari = await denemeUyarisiOku(k.sube);
  const b = { dil: k.dil, yerel: k.yerel, currency: k.sube.currency ?? ulkeOf(k.sube.country).paraBirimi, saatDilimi: saatDilimiOf(k.sube.country) };
  return (
    <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
      <div lang={k.dil}>
        <PageHeader
          title={m.baslik}
          path={MAGAZA_STOK_YOLU}
          role={k.me.role}
          dil={k.dil}
          description={m.aciklama(k.sube.name)}
          actions={veri.ozet && veri.toplam > 0 ? <StokOzetiIndir key={`${suzgec}|${q}|${deneme}|${veri.yer}|${veri.bolum?.secili}`} subeId={k.sube.id} dil={k.dil} suzgec={suzgec} q={q} deneme={deneme} yer={yerSorgusu(veri.yer)} bolum={veri.bolum ? bolumSorgusu(veri.bolum.secili) : null} /> : undefined}
        />
        {uyari === "bekle" ? (
          <div className="mb-4">
            <DenemeUyarisi tur={uyari} dil={k.dil} />
          </div>
        ) : null}
        <StokOzetiEkrani veri={veri} b={b} q={q} suzgec={suzgec} deneme={deneme} azYazar={can(k.me.role, "katalog.yonet")} />
      </div>
    </DilKoku>
  );
}
