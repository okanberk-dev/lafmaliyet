import { ChevronLeft, History, Layers, PackageSearch } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { EtiketDugmesi } from "@/components/magaza/etiket-penceresi";
import { UrunArsivDugmesi } from "@/components/magaza/urun-arsiv";
import { UrunEslesmesi } from "@/components/magaza/urun-eslesmesi";
import { DuzenlenenUrunFormu } from "@/components/magaza/urun-formu";
import { DurumRozeti, Fiyat, StokBilgisi, type Bicim } from "@/components/magaza/urun-parcalari";
import { Uyari } from "@/components/magaza/sayim-bitir";
import { PageHeader } from "@/components/panel/page-header";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { hasFeature } from "@/lib/branch-features";
import { niteliklerOzeti } from "@/lib/perakende/katalog";
import { MAGAZA_URUNLER_YOLU, urunYolu } from "@/lib/perakende/magaza-ekranlari";
import { agacDuzlestir, anMetni, maliyetsiz } from "@/lib/perakende/urun-ekrani";
import { fiyatMetni, urunMetinleri } from "@/lib/perakende/urun-metin";
import { selectedBranchRow } from "@/server/branch-scope";
import { magazaAzVarsayilani } from "@/server/perakende/az-kalan";
import { grupCesitleri, katalogAgaci, maliyetGorur, urunGecmisi, urunGetir, type UrunGecmisSatiri } from "@/server/perakende/katalog";
import { hazirBaslik } from "@/server/dil";
import { urunSayfaBasligi } from "@/server/magaza-basligi";
import { stokGorunumleri } from "@/server/perakende/urun-bul";

import { UrunKapali, urunKapisi } from "../ortak";

/** Sekme başlığı şubenin dilinde ("Product" / "Ürün") */
export async function generateMetadata(): Promise<Metadata> {
  return hazirBaslik(await urunSayfaBasligi(await selectedBranchRow().catch(() => null), "urun"));
}

/**
 * Ürünün sayfası (KP-23): düzenleme formu (bütün alanlar, ürünün sürümüyle), son bilinen stok (kör sayımda gizli), arşivle ya da
 * arşivden al (onaylı), aynı gruptaki çeşitler (fiyat ve stokla) ve ürünün kendi geçmişi (eklendi, fiyat eski → yeni,
 * güncellendi, arşiv). Alış maliyeti yalnız yöneticinin formunda; müdürün sayfasına, yanıtına ve HTML'ine girmez. Başka şubenin
 * ürünü "bulunamadı"
 */
export default function UrunPage({ params }: PageProps<"/panel/magaza/urunler/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton rows={8} />}>
      <Icerik params={params} />
    </Suspense>
  );
}

async function Icerik({ params }: { params: Promise<{ id: string }> }) {
  const [k, { id }] = await Promise.all([urunKapisi("katalog.yonet"), params]);
  if (!k.acik) {
    const m = urunMetinleri(k.dil);
    return (
      <>
        <PageHeader title={m.urunAdi} path={MAGAZA_URUNLER_YOLU} role={k.me.role} dil={k.dil} />
        <UrunKapali dil={k.dil} neden={k.neden} />
      </>
    );
  }
  const { b } = k;
  const m = urunMetinleri(b.dil);
  const no = /^\d{1,10}$/.test(id) ? Number(id) : NaN;
  const urun = Number.isFinite(no) ? await urunGetir(k.kisi, k.sube.id, no) : null;
  const geri = (
    <Link href={MAGAZA_URUNLER_YOLU} className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-ink-mute hover:text-ink" data-geri="">
      <ChevronLeft size={16} aria-hidden="true" />
      {m.geri}
    </Link>
  );
  if (!urun)
    return (
      <DilKoku dil={b.dil} saatDilimi={b.saatDilimi}>
        <div lang={b.dil}>
          {geri}
          <PageHeader title={m.urunAdi} path={MAGAZA_URUNLER_YOLU} role={k.me.role} dil={b.dil} />
          <EmptyState icon={<PackageSearch size={22} aria-hidden="true" />} title={m.urunYok} />
        </div>
      </DilKoku>
    );
  const [cesitler, gecmis, agac, azVarsayilan, kendiStogu] = await Promise.all([
    grupCesitleri(k.kisi, k.sube.id, urun.grupKodu, urun.id),
    urunGecmisi(k.kisi, k.sube.id, urun.id),
    katalogAgaci(k.kisi, k.sube.id, "hepsi"),
    magazaAzVarsayilani(k.kisi, k.sube.id),
    // Ürünün kendisi yerlerine dağılımıyla (hangi depoda, hangi bölümde kaç adet); çeşitler yalnız toplamla
    stokGorunumleri(k.kisi, k.sube.id, [urun], undefined, { dagilim: true }),
  ]);
  const stok = await stokGorunumleri(k.kisi, k.sube.id, cesitler);
  const maliyet = maliyetGorur(k.me.role);
  // Müdürün formuna maliyet anahtarı hiç gitmez (veri katmanı zaten koymaz; burada da çıkarılır)
  const formUrunu = maliyet ? urun : maliyetsiz(urun);

  return (
    <DilKoku dil={b.dil} saatDilimi={b.saatDilimi}>
      <div lang={b.dil} data-urun-sayfasi={urun.id}>
        {geri}
        <PageHeader
          title={urun.ad}
          path={MAGAZA_URUNLER_YOLU}
          role={k.me.role}
          dil={b.dil}
          description={niteliklerOzeti(urun.nitelikler) || undefined}
          actions={
            <>
              {/* Arşivdeki ve fiyatı 0 olan ürünün etiketi basılmaz */}
              {hasFeature(k.sube, "etiket") && !urun.arsivlendi && urun.fiyat > 0 ? <EtiketDugmesi subeId={k.sube.id} dil={b.dil} yerel={b.yerel} hedef={{ ids: [urun.id] }} /> : null}
              <UrunArsivDugmesi subeId={k.sube.id} id={urun.id} rev={urun.rev} arsivde={!!urun.arsivlendi} dil={b.dil} />
            </>
          }
        />
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
          <div className="flex min-w-0 flex-col gap-4">
            <UrunEslesmesi id={urun.id} dil={b.dil} />
            {urun.arsivlendi ? <Uyari ton="warn">{m.arsivdeAciklama}</Uyari> : null}
            {urun.fiyat === 0 && !urun.arsivlendi ? <Uyari ton="warn">{m.fiyatSifir}</Uyari> : null}
            <section className="flex flex-wrap items-start gap-x-8 gap-y-3 rounded-card bg-surface p-4 ring-1 ring-line" data-urun-ozeti="">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-medium text-ink-mute">{m.fiyat}</span>
                <Fiyat fiyat={urun.fiyat} liste={urun.listeFiyati} b={b} buyuk />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-xs font-medium text-ink-mute">{m.stok}</span>
                <StokBilgisi stok={kendiStogu.get(urun.id) ?? { durum: "bildirilmedi" }} birim={urun.satisBirimi} b={b} tasi={urun.id} />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-xs font-medium text-ink-mute">{m.durumEtiket}</span>
                <DurumRozeti aktif={urun.aktif} arsivlendi={urun.arsivlendi} dil={b.dil} />
              </div>
            </section>
            {urun.arsivlendi ? null : (
              <section className="rounded-card bg-surface p-4 ring-1 ring-line sm:p-6">
                <DuzenlenenUrunFormu
                  key={urun.id}
                  subeId={k.sube.id}
                  dil={b.dil}
                  currency={b.currency}
                  yerel={b.yerel}
                  kesir={k.kesir}
                  maliyet={maliyet}
                  urun={formUrunu}
                  kategoriOnerileri={agacDuzlestir(agac.kokler).map((d) => d.yol)}
                  vergi={k.vergi}
                  azVarsayilan={azVarsayilan.esik}
                  okuyucu={k.okuyucu}
                />
              </section>
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <section className="flex flex-col gap-2 rounded-card bg-surface p-4 ring-1 ring-line" data-cesitler={cesitler.length}>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Layers size={16} aria-hidden="true" />
                {m.cesitler}
              </h2>
              {!urun.grupKodu ? (
                <p className="text-sm text-ink-mute">{m.grupYok}</p>
              ) : cesitler.length === 0 ? (
                <p className="text-sm text-ink-mute">{m.cesitYok}</p>
              ) : (
                <ul className="-mx-2 flex flex-col">
                  {cesitler.map((c) => (
                    <li key={c.id}>
                      <Link href={urunYolu(c.id)} className="grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-xl px-2 py-1.5 hover:bg-sunken" data-cesit={c.id}>
                        <span className="flex min-w-0 flex-col">
                          <span className="text-sm break-words text-ink">{niteliklerOzeti(c.nitelikler) || c.ad}</span>
                          <StokBilgisi stok={stok.get(c.id) ?? { durum: "bildirilmedi" }} birim={c.satisBirimi} b={b} kisa />
                        </span>
                        <Fiyat fiyat={c.fiyat} liste={c.listeFiyati} b={b} className="flex-col items-end gap-0" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="flex flex-col gap-2 rounded-card bg-surface p-4 ring-1 ring-line" data-gecmis={gecmis.length}>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
                <History size={16} aria-hidden="true" />
                {m.gecmis}
              </h2>
              {gecmis.length === 0 ? (
                <p className="text-sm text-ink-mute">{m.gecmisYok}</p>
              ) : (
                <ol className="flex flex-col gap-2">
                  {gecmis.map((g) => (
                    <GecmisSatiri key={g.id} g={g} b={b} kodlu={k.vergi.kodlu} />
                  ))}
                </ol>
              )}
            </section>
          </div>
        </div>
      </div>
    </DilKoku>
  );
}

/** Geçmişin satırı; `kodlu` şubenin ülkesinden (vergi.ts kdvGorunumu): Türkiye'de vergi kodu alanı "KDV oranı" diye yazılır */
function GecmisSatiri({ g, b, kodlu }: { g: UrunGecmisSatiri; b: Bicim; kodlu: boolean }) {
  const m = urunMetinleri(b.dil);
  const alanAdi = (a: string) => (a === "vergiKodu" && !kodlu ? m.kdv.alan : (m.alanAdi[a] ?? a));
  const para = (v: number | null) => (v == null ? m.bos_ : fiyatMetni(v, b.currency, b.yerel));
  const ayrinti: string[] = [];
  if (g.degisim.fiyat) ayrinti.push(`${g.tur === "eklendi" ? "" : `${para(g.degisim.fiyat[0])} → `}${para(g.degisim.fiyat[1])}`);
  if (g.degisim.liste) ayrinti.push(`${m.liste} ${g.tur === "eklendi" ? "" : `${para(g.degisim.liste[0])} → `}${para(g.degisim.liste[1])}`);
  if (g.degisim.alanlar?.length) ayrinti.push(g.degisim.alanlar.map(alanAdi).join(", "));
  return (
    <li className="flex flex-col border-l-2 border-line pl-3" data-gecmis-satiri={g.tur}>
      <span className="text-sm font-medium text-ink">
        {m.gecmisTur[g.tur] ?? g.tur}
        {g.degisim.geriAlma ? (
          <span className="font-normal text-ink-mute" data-gecmis-ice="geri">
            {" "}
            · {m.iceAktarmaGeriAlindi}
          </span>
        ) : g.degisim.aktarim ? (
          <span className="font-normal text-ink-mute" data-gecmis-ice="aktarma">
            {" "}
            · {m.iceAktarma}
          </span>
        ) : g.toplu ? (
          <span className="font-normal text-ink-mute"> · {m.toplu}</span>
        ) : null}
      </span>
      {ayrinti.length ? (
        <span className="text-sm text-ink-soft tabular" data-gecmis-ayrinti="">
          {ayrinti.join(" · ")}
        </span>
      ) : null}
      <span className="text-xs text-ink-mute">{[g.kisi, anMetni(g.an, b.yerel, b.saatDilimi)].filter(Boolean).join(" · ")}</span>
    </li>
  );
}
