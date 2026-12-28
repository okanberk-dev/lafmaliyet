import { ChevronLeft, ChevronRight, Plus, Tags, Upload } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { MagazaKdv } from "@/components/magaza/magaza-kdv";
import { Uyari } from "@/components/magaza/sayim-bitir";
import { KategoriSecici, UrunArama } from "@/components/magaza/urun-arama";
import { UrunListesi, type ListeUrunu } from "@/components/magaza/urun-listesi";
import { PageHeader } from "@/components/panel/page-header";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { MAGAZA_ICE_AKTAR_YOLU, MAGAZA_URUNLER_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { hasFeature } from "@/lib/branch-features";
import { agacDuzlestir, LISTE_DURUMLARI, maliyetsiz, listeAdresi, listeDurumuOf, sayfaOf, yolZinciri, type KategoriDugumu, type ListeDurumu } from "@/lib/perakende/urun-ekrani";
import { hataMetni, urunMetinleri } from "@/lib/perakende/urun-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import { selectedBranchRow } from "@/server/branch-scope";
import { hazirBaslik } from "@/server/dil";
import { urunSayfaBasligi } from "@/server/magaza-basligi";
import { magazaAzVarsayilani } from "@/server/perakende/az-kalan";
import { katalogAgaclari, katalogListele, SAYFA_BOYU } from "@/server/perakende/katalog";
import { stokGorunumleri } from "@/server/perakende/urun-bul";
import { UserError } from "@/server/user-error";

import { UrunKapali, urunKapisi } from "./ortak";

/** Sekme başlığı şubenin dilinde ("Products" / "Ürünler") */
export async function generateMetadata(): Promise<Metadata> {
  return hazirBaslik(await urunSayfaBasligi(await selectedBranchRow().catch(() => null), "liste"));
}

/**
 * Mağazanın Ürünler ekranı (KP-23; docs/PERAKENDE-KATALOG.md §9): arama (ad ve renk içinde, harf katlanmış ve
 * eşanlamlılarıyla; barkod tam, stok kodu başı, grup kodu tam;
 * tam barkodla okutma ürünü açar), durum süzgeci, kategori ağacı (her düğümde aramaya uyan sayı; tıklamak önek süzgeci; telefonda açılır
 * liste), sunucuda 50'şerlik sayfa, satırda ad, nitelikler, kodlar, fiyat (liste fiyatı üstü çizili), vergi kodu, rozet ve son
 * bilinen stok (kör sayımda gizli). Toplu işlem ve Yeni ürün. Kapı `katalog.yonet` (yönetici, müdür); alış maliyeti listeye
 * hiç gelmez. Başlığın altında mağazanın KDV'si (sahibin kararı, 14 Aralık 2026): varsayılan oranın seçimi ve uyarıları
 */
export default function MagazaUrunlerPage({ searchParams }: PageProps<"/panel/magaza/urunler">) {
  return (
    <Suspense fallback={<PageSkeleton rows={8} />}>
      <Icerik searchParams={searchParams} />
    </Suspense>
  );
}

const ilk = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function Icerik({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [k, sp] = await Promise.all([urunKapisi("katalog.yonet"), searchParams]);
  if (!k.acik) {
    const m = urunMetinleri(k.dil);
    return (
      <>
        <PageHeader title={m.baslik} path={MAGAZA_URUNLER_YOLU} role={k.me.role} dil={k.dil} />
        <UrunKapali dil={k.dil} neden={k.neden} />
      </>
    );
  }
  const { b } = k;
  const m = urunMetinleri(b.dil);
  const q = (ilk(sp.q) ?? "").slice(0, 200);
  const durum = listeDurumuOf(ilk(sp.durum));
  const kategori = (ilk(sp.kategori) ?? "").slice(0, 600) || null;
  const sayfa = sayfaOf(ilk(sp.sayfa));

  let liste: Awaited<ReturnType<typeof katalogListele>>;
  let agaclar: Awaited<ReturnType<typeof katalogAgaclari>>;
  let hata: string | null = null;
  try {
    [liste, agaclar] = await Promise.all([
      katalogListele(k.kisi, k.sube.id, { arama: q, durum, kategori: kategori ?? undefined, sayfa }),
      katalogAgaclari(k.kisi, k.sube.id, { arama: q, durum, kategori: kategori ?? undefined }),
    ]);
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    hata = e.message;
    [liste, agaclar] = await Promise.all([katalogListele(k.kisi, k.sube.id, { durum, sayfa: 1 }), katalogAgaclari(k.kisi, k.sube.id, { durum })]);
  }
  // Sayaçlar aramaya uyar (`agac`); başlığın ürün sayısı ve kategorinin toplu işlemi aramadan bağımsızdır (`tam`)
  const { tam, agac } = agaclar;
  const sayfaSayisi = Math.max(1, Math.ceil(liste.toplam / SAYFA_BOYU));
  const [stok, azVarsayilan] = await Promise.all([stokGorunumleri(k.kisi, k.sube.id, liste.urunler), magazaAzVarsayilani(k.kisi, k.sube.id)]);
  // Alış maliyeti listeye ve istemciye gitmez (yöneticide de: liste maliyet göstermez)
  const urunler: ListeUrunu[] = liste.urunler.map((u) => ({ ...maliyetsiz(u), stok: stok.get(u.id) ?? { durum: "bildirilmedi" } }));
  const duz = agacDuzlestir(agac.kokler);
  const secili = kategori ? agacDuzlestir(tam.kokler).find((d) => d.yol === kategori) : undefined;
  const adres = (p: { q?: string; durum?: ListeDurumu; kategori?: string | null; sayfa?: number }) =>
    listeAdresi(MAGAZA_URUNLER_YOLU, { q: p.q ?? q, durum: p.durum ?? durum, kategori: p.kategori === undefined ? kategori : p.kategori, sayfa: p.sayfa });

  const eylem = (
    <>
      <ButtonLink href={MAGAZA_ICE_AKTAR_YOLU} variant="outline" size="lg" data-ice-aktar="">
        <Upload size={18} aria-hidden="true" />
        {m.iceAktar}
      </ButtonLink>
      <ButtonLink href={`${MAGAZA_URUNLER_YOLU}/yeni`} variant="primary" size="lg" data-yeni-urun="">
        <Plus size={18} aria-hidden="true" />
        {m.yeniUrun}
      </ButtonLink>
    </>
  );

  return (
    <DilKoku dil={b.dil} saatDilimi={b.saatDilimi}>
      <div lang={b.dil}>
        <PageHeader title={m.baslik} path={MAGAZA_URUNLER_YOLU} role={k.me.role} dil={k.b.dil} description={m.listeAciklama(k.sube.name, tam.toplam)} actions={eylem} />
        <div className="mb-4">
          <MagazaKdv subeId={k.sube.id} dil={b.dil} vergi={k.vergi} />
        </div>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
          <aside className="hidden w-64 shrink-0 lg:block" aria-label={m.kategoriler} data-kategori-agaci="">
            <h2 className="mb-2 text-sm font-semibold text-ink">{m.kategoriler}</h2>
            <ul className="flex flex-col gap-0.5 text-sm">
              <li>
                <Link href={adres({ kategori: null, sayfa: 1 })} className={dugumSinifi(!kategori)} aria-current={!kategori ? "page" : undefined}>
                  <span className="min-w-0 flex-1 break-words">{m.tumKategoriler}</span>
                  <span className="text-xs text-ink-mute tabular">{sayi(agac.toplam, b.dil)}</span>
                </Link>
              </li>
              <Dugumler dugumler={agac.kokler} acik={new Set(yolZinciri(kategori))} secili={kategori} adres={(yol) => adres({ kategori: yol, sayfa: 1 })} dil={b.dil} />
            </ul>
          </aside>
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <div className="flex flex-col gap-3">
              <UrunArama subeId={k.sube.id} dil={b.dil} okuyucu={k.okuyucu} q={q} durum={durum} kategori={kategori} />
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <nav aria-label={m.durumEtiket} className="flex flex-wrap gap-1.5" data-durum-suzgeci="">
                  {LISTE_DURUMLARI.map((d) => (
                    <Link
                      key={d}
                      href={adres({ durum: d, sayfa: 1 })}
                      aria-current={d === durum ? "page" : undefined}
                      className={cn(
                        "inline-flex min-h-11 items-center rounded-full px-4 text-sm ring-1 ring-inset",
                        d === durum ? "bg-ink font-medium text-on-solid ring-ink" : "bg-surface text-ink-soft ring-line-strong hover:bg-sunken",
                      )}
                      data-durum={d}
                    >
                      {m.durum[d]}
                    </Link>
                  ))}
                </nav>
                <KategoriSecici dil={b.dil} secenekler={duz} kategori={kategori} q={q} durum={durum} className="lg:hidden sm:ml-auto sm:w-64" />
              </div>
            </div>
            {hata ? (
              <Uyari ton="bad" alert>
                {hataMetni(hata, b.dil)}
              </Uyari>
            ) : null}
            <p className="text-sm text-ink-mute" data-liste-toplam={liste.toplam}>
              {m.urunSayisi(liste.toplam)}
              {secili ? ` · ${secili.yol}` : ""}
            </p>
            {liste.urunler.length === 0 ? (
              tam.toplam === 0 && !q && durum === "acik" ? (
                <EmptyState icon={<Tags size={22} aria-hidden="true" />} title={m.bosKatalog} description={m.bosKatalogAciklama} />
              ) : (
                <EmptyState icon={<Tags size={22} aria-hidden="true" />} title={m.bos} description={m.bosAciklama} />
              )
            ) : (
              <UrunListesi
                subeId={k.sube.id}
                b={b}
                kesir={k.kesir}
                urunler={urunler}
                toplam={liste.toplam}
                suzgec={{ arama: q || undefined, kategori: kategori ?? undefined, durum }}
                kategori={secili ? { yol: secili.yol, sayi: secili.sayi } : null}
                vergi={k.vergi}
                azVarsayilan={azVarsayilan.esik}
                etiket={hasFeature(k.sube, "etiket")}
              />
            )}
            {sayfaSayisi > 1 ? (
              <nav className="flex items-center justify-between gap-2" aria-label={m.sayfa(liste.sayfa, sayfaSayisi)} data-sayfalama="">
                {liste.sayfa > 1 ? (
                  <ButtonLink href={adres({ sayfa: liste.sayfa - 1 })} variant="secondary" size="lg" data-onceki="">
                    <ChevronLeft size={18} aria-hidden="true" />
                    {m.onceki}
                  </ButtonLink>
                ) : (
                  <span />
                )}
                <span className="text-sm text-ink-mute tabular" data-sayfa={liste.sayfa}>
                  {m.sayfa(liste.sayfa, sayfaSayisi)}
                </span>
                {liste.sayfa < sayfaSayisi ? (
                  <ButtonLink href={adres({ sayfa: liste.sayfa + 1 })} variant="secondary" size="lg" data-sonraki="">
                    {m.sonraki}
                    <ChevronRight size={18} aria-hidden="true" />
                  </ButtonLink>
                ) : (
                  <span />
                )}
              </nav>
            ) : null}
          </div>
        </div>
      </div>
    </DilKoku>
  );
}

const sayi = (n: number, dil: SubeDili) => n.toLocaleString(dil === "en" ? "en-GB" : "tr-TR");

const dugumSinifi = (secili: boolean) =>
  cn("flex min-h-11 items-center gap-2 rounded-xl px-3 py-1.5 hover:bg-sunken focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none", secili ? "bg-accent-soft font-medium text-accent-ink" : "text-ink-soft");

/** Kategori ağacının düğümleri: seçili düğümün zinciri açık, öbürü kapalı (alt düğümler seçilince açılır) */
function Dugumler({ dugumler, acik, secili, adres, dil, derinlik = 0 }: { dugumler: KategoriDugumu[]; acik: Set<string>; secili: string | null; adres: (yol: string) => string; dil: SubeDili; derinlik?: number }) {
  return (
    <>
      {dugumler.map((d) => (
        <li key={d.yol}>
          <Link
            href={adres(d.yol)}
            className={dugumSinifi(d.yol === secili)}
            style={{ paddingLeft: `${0.75 + derinlik * 0.875}rem` }}
            aria-current={d.yol === secili ? "page" : undefined}
            data-kategori={d.yol}
          >
            <span className="min-w-0 flex-1 break-words">{d.ad}</span>
            <span className="text-xs text-ink-mute tabular">{sayi(d.sayi, dil)}</span>
          </Link>
          {d.cocuklar.length && acik.has(d.yol) ? (
            <ul className="flex flex-col gap-0.5">
              <Dugumler dugumler={d.cocuklar} acik={acik} secili={secili} adres={adres} dil={dil} derinlik={derinlik + 1} />
            </ul>
          ) : null}
        </li>
      ))}
    </>
  );
}
