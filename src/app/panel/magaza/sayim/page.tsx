import { ChevronDown, ChevronRight, Info, LayoutGrid, ScanBarcode, Sigma } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { BolumAdetleri } from "@/components/magaza/bolum-adetleri";
import { GercekOlduNotu } from "@/components/magaza/deneme-uyarisi";
import { GecToplama } from "@/components/magaza/gec-toplama";
import { SayimBitir } from "@/components/magaza/sayim-bitir";
import { SayimEylemleri } from "@/components/magaza/sayim-eylemleri";
import { SayimGeriAl, SayimSil } from "@/components/magaza/sayim-sil";
import { TelefondakiKuyruklar } from "@/components/magaza/telefondaki-kuyruklar";
import { Zaman } from "@/components/magaza/zaman";
import { PageHeader } from "@/components/panel/page-header";
import { Badge, type Tone } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { isAnaAdmin } from "@/lib/asil-yonetici";
import { hasFeature } from "@/lib/branch-features";
import type { YerinAcikSayimi } from "@/lib/perakende/birlikte-sayim";
import { magazaHata } from "@/lib/perakende/hata-metin";
import { magazaBolumleriMetinleri } from "@/lib/perakende/magaza-bolumleri-metin";
import { MAGAZA_BOLUMLER_YOLU, MAGAZA_SAYIM_YOLU, sayimToplaYolu } from "@/lib/perakende/magaza-ekranlari";
import { sayimDurumSozu } from "@/lib/perakende/mal-kabul-metin";
import { bolumSayimiMetinleri } from "@/lib/perakende/bolum-sayimi-metin";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import { sayimEylemleriOf } from "@/lib/perakende/sayim-onay";
import { onayMetinleri } from "@/lib/perakende/sayim-onay-metin";
import { SILINENLER_GUN, sayimSilinebilir } from "@/lib/perakende/sayim-silme";
import { sayimSilmeMetinleri } from "@/lib/perakende/sayim-silme-metin";
import { sayimToplaMetinleri } from "@/lib/perakende/sayim-topla-metin";
import type { BelgeDurumu } from "@/lib/perakende/stok-belgesi";
import type { SubeDili } from "@/lib/sube-tipi";
import { depoSecenekleri } from "@/server/perakende/ic-depo";
import { silinenSayimlar, silmeEngelleri, type SilinenSayim, type SilmeEngeli } from "@/server/perakende/sayim-silme";
import { gecUygulananToplamalar, toplanabilirYerler } from "@/server/perakende/sayim-topla";
import { acikSayimlar, beklenenGorur, belgeleriListele, type BelgeOzeti } from "@/server/perakende/stok-belgesi";
import { magazaBolumuVar } from "@/server/perakende/yer-bolumleri";
import { selectedBranchRow } from "@/server/branch-scope";
import { getDb } from "@/server/db";
import { hazirBaslik } from "@/server/dil";
import { sayimSayfaBasligi } from "@/server/magaza-basligi";

import { MagazaKapali, magazaKapisi, stokKisisiOf } from "./kapi";

/** Sekme başlığı şubenin dilinde (İngilizce mağazada "Stock count") */
export async function generateMetadata(): Promise<Metadata> {
  return hazirBaslik(await sayimSayfaBasligi(await selectedBranchRow().catch(() => null), "liste"));
}

const DURUM_TONU: Record<BelgeDurumu, Tone> = {
  sayiliyor: "orange",
  taslak: "gray",
  kasada: "blue",
  incelemede: "amber",
  onaylandi: "green",
  uygulandi: "green",
  iptal: "gray",
  geri_cekildi: "gray",
};

/**
 * Mağazanın sayımları (KP-48a, KP-48b): durum, tür, açan, açılış anı ve sayılan ürün sayısı; "Sayım aç" (açık
 * sayımı olan yere "Sayıma katıl"). Satırın eylemleri duruma ve yetkiye göre: sayılırken Bitir (`stok.say`), yetkiliye (`stok.onay`) İncele,
 * Saymaya devam, İptal ve Geri çek. Biten sayımda asıl yöneticiye "Sil", listenin altında Silinenler ("Geri al", 30 gün). Sunucu
 * her eylemi yeniden denetler
 */
export default function MagazaSayimlariPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <Icerik />
    </Suspense>
  );
}

async function Icerik() {
  const k = await magazaKapisi();
  const m = sayimMetinleri(k.dil);
  if (!k.acik)
    return (
      <>
        <PageHeader title={m.baslik} path={MAGAZA_SAYIM_YOLU} role={k.me.role} dil={k.dil} />
        <MagazaKapali dil={k.dil} neden={k.neden} />
      </>
    );
  const kisi = stokKisisiOf(k.me);
  const yetkili = beklenenGorur(k.me.role);
  const asil = isAnaAdmin(k.me);
  const [{ belgeler }, bolumlu, yerler, gecler, silinenler, engeller, acikler, depolar] = await Promise.all([belgeleriListele(kisi, k.sube.id, { tur: "sayim", sayfaBoyu: 50 }), yetkili && magazaBolumuVar(kisi, k.sube.id), yetkili ? toplanabilirYerler(getDb(), k.sube.id) : [], yetkili ? gecUygulananToplamalar(getDb(), k.sube.id) : [], asil ? silinenSayimlar(kisi, k.sube.id) : [], asil ? silmeEngelleri(kisi, k.sube.id) : null, acikSayimlar(kisi, k.sube.id), depoSecenekleri(kisi, k.sube.id)]);
  const toplanir = yerler.some((y) => y === null || hasFeature(k.sube, "icdepo"));
  const tm = sayimToplaMetinleri(k.dil);
  const om = onayMetinleri(k.dil);
  const sm = bolumSayimiMetinleri(k.dil);
  const durumRozeti = (b: BelgeOzeti) => {
    const d = sayimDurumSozu(k.dil, b.durum, { yetkili, egitim: b.egitim });
    return <Badge tone={d.egitimde ? "amber" : DURUM_TONU[b.durum]}>{d.metin}</Badge>;
  };
  // Yer başına bir açık sayım: sayılana katılınır, açık sayımı olmayan yere yenisi açılır (açılış sayımı tek başına yapılır)
  const yerOf = (a: YerinAcikSayimi) => a.yerAdi ?? m.magaza;
  const bosYerVar = !acikler.some((a) => a.acilis) && [null, ...depolar.map((d) => d.id)].some((yer) => !acikler.some((a) => a.yer === yer));
  const acEylemi = (
    <>
      {acikler.map((a, n) => (
        <ButtonLink key={a.id} href={`${MAGAZA_SAYIM_YOLU}/${a.id}`} variant={n === 0 ? "primary" : "secondary"} size="lg" data-acik-sayima-git={a.id}>
          <ScanBarcode size={18} aria-hidden="true" />
          {a.durum !== "sayiliyor" ? (acikler.length > 1 ? `${om.acikSayimaGit}: ${yerOf(a)}` : om.acikSayimaGit) : acikler.length > 1 || depolar.length ? m.birlikte.katil(yerOf(a)) : m.sayimaDevam}
        </ButtonLink>
      ))}
      {bosYerVar ? (
        <ButtonLink href={`${MAGAZA_SAYIM_YOLU}/yeni`} variant={acikler.length ? "secondary" : "primary"} size="lg" data-sayim-ac="">
          <ScanBarcode size={18} aria-hidden="true" />
          {m.sayimAc}
        </ButtonLink>
      ) : null}
    </>
  );
  const eylem =
    bolumlu || toplanir ? (
      <>
        {toplanir ? (
          <ButtonLink href={sayimToplaYolu()} variant="secondary" size="lg" data-sayimlari-topla="">
            <Sigma size={18} aria-hidden="true" />
            {tm.dugme}
          </ButtonLink>
        ) : null}
        {bolumlu ? (
          <ButtonLink href={MAGAZA_BOLUMLER_YOLU} variant="secondary" size="lg" data-magaza-bolumleri="">
            <LayoutGrid size={18} aria-hidden="true" />
            {magazaBolumleriMetinleri(k.dil).bolumler}
          </ButtonLink>
        ) : null}
        {acEylemi}
      </>
    ) : (
      acEylemi
    );
  return (
    <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
      <div lang={k.dil}>
        <PageHeader title={m.baslik} path={MAGAZA_SAYIM_YOLU} role={k.me.role} dil={k.dil} description={`${k.sube.name} · ${m.listeAciklama}`} actions={eylem} />
        {acikler.map((acik) => (
          <p key={acik.id} className="mb-4 flex items-start gap-2 text-sm text-ink-soft" data-acik-sayim={acik.durum}>
            <Info size={16} className="mt-0.5 shrink-0 text-ink-mute" aria-hidden="true" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{`${sm.acikVar[acik.durum](acikler.length > 1 || acik.yerAdi ? `${m.belgeAdi(acik.id)} (${yerOf(acik)})` : m.belgeAdi(acik.id))}. ${acik.durum === "sayiliyor" ? sm.birlikte : sm.bolumAcarken}`}</span>
          </p>
        ))}
        <TelefondakiKuyruklar kisiId={k.me.id} sube={k.sube.id} dil={k.dil} className="mb-4" />
        {gecler.length ? (
          <div className="mb-4 flex flex-col gap-2">
            {gecler.map((x) => (
              <GecToplama key={x.id} id={x.id} yer={x.yer} dil={k.dil} />
            ))}
          </div>
        ) : null}
        {belgeler.length === 0 ? (
          <EmptyState icon={<ScanBarcode size={22} aria-hidden="true" />} title={m.bos} description={m.bosAciklama} />
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line" data-sayim-listesi="">
            {belgeler.map((b) => (
              <li key={b.id} data-sayim-satiri={b.id} data-durum={b.durum}>
                <Link
                  href={`${MAGAZA_SAYIM_YOLU}/${b.id}`}
                  className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-sunken focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-medium text-ink">{m.belgeAdi(b.id)}</span>
                      {durumRozeti(b)}
                      {b.depo ? (
                        <span data-belge-yeri={b.depo.id}>
                          <Badge tone="gray">{b.depo.ad}</Badge>
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-sm text-ink-mute">
                      {b.toplanan ? `${tm.belge.tur}: ${b.toplanan.map((x) => `#${x}`).join(", ")}` : b.bolumAdetleri ? sm.ad : b.sayilanBolumler ? sm.adli(b.sayilanBolumler.join(", ")) : b.kapsam === "bolum" ? m.bolum : m.tam}
                      {b.acilis ? ` · ${m.acilis}` : ""}
                      {b.acan ? ` · ${m.acan(b.acan)}` : ""}
                    </p>
                    {b.bolumAdetleri ? <BolumAdetleri dil={k.dil} bolumler={b.bolumAdetleri} className="mt-0.5" /> : null}
                    <p className="mt-0.5 text-xs text-ink-mute">
                      <Zaman iso={b.acildi} yerel={k.yerel} />
                      {b.toplanan ? null : ` · ${m.sayilanUrun(b.netUrun)}`}
                    </p>
                    {b.yazilmayanVar ? (
                      <p className="mt-0.5 text-xs text-warn" data-yazilmayan-var="">
                        {om.yazilmayan.var}
                      </p>
                    ) : null}
                    {yetkili && b.gercekOldu ? (
                      <p className="mt-0.5 text-xs text-ink-mute">
                        <GercekOlduNotu iso={b.gercekOldu} yerel={k.yerel} dil={k.dil} />
                      </p>
                    ) : null}
                  </div>
                  <ChevronRight size={18} className="shrink-0 text-ink-mute" aria-hidden="true" />
                </Link>
                <SatirEylemleri b={b} yetkili={yetkili} asil={asil} engel={engeller?.get(b.id)} sube={k.sube.id} kisiId={k.me.id} dil={k.dil} />
              </li>
            ))}
          </ul>
        )}
        {silinenler.length ? <Silinenler sayimlar={silinenler} dil={k.dil} yerel={k.yerel} /> : null}
      </div>
    </DilKoku>
  );
}

/** Satırın eylemleri (bağlantının dışında: düğme bağlantının içinde olmaz) */
function SatirEylemleri({ b, yetkili, asil, engel, sube, kisiId, dil }: { b: BelgeOzeti; yetkili: boolean; asil: boolean; engel?: SilmeEngeli; sube: string; kisiId: number; dil: SubeDili }) {
  const om = onayMetinleri(dil);
  const bitir = b.durum === "sayiliyor";
  const incele = yetkili && b.durum === "incelemede";
  const eylemler = yetkili && sayimEylemleriOf(b.durum).length > 0;
  const uygulandi = b.durum === "uygulandi";
  const silinir = asil && sayimSilinebilir(b.durum);
  if (!bitir && !incele && !eylemler && !uygulandi && !silinir) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 pb-3" data-satir-eylemleri="">
      {bitir ? <SayimBitir belgeId={b.id} surum={b.surum} sube={sube} kisiId={kisiId} dil={dil} yer="liste" /> : null}
      {incele ? (
        <ButtonLink href={`${MAGAZA_SAYIM_YOLU}/${b.id}#fark`} variant="primary" size="sm">
          {om.incele}
        </ButtonLink>
      ) : null}
      {eylemler ? <SayimEylemleri belgeId={b.id} surum={b.surum} durum={b.durum} dil={dil} yer="liste" toplama={!!b.toplanan} /> : null}
      {uygulandi ? <span className="text-xs text-ink-mute">{om.geriCekilemez}</span> : null}
      {silinir ? <SayimSil belgeId={b.id} uygulandi={uygulandi} engel={engel && magazaHata[dil].belge.silme[engel.neden](engel.toplama)} dil={dil} /> : null}
    </div>
  );
}

/** Asıl yöneticinin sildiği sayımlar, son 30 günün: sayfası açılır, listeye geri döndürülür */
function Silinenler({ sayimlar, dil, yerel }: { sayimlar: readonly SilinenSayim[]; dil: SubeDili; yerel: string }) {
  const m = sayimSilmeMetinleri(dil);
  const sm = sayimMetinleri(dil);
  return (
    <details className="group/silinenler mt-6" data-silinen-sayimlar={sayimlar.length}>
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm font-medium text-ink-soft outline-none select-none [&::-webkit-details-marker]:hidden focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-accent/50">
        {m.silinenler} ({sayimlar.length})
        <ChevronDown size={16} aria-hidden="true" className="shrink-0 motion-safe:transition-transform group-open/silinenler:rotate-180" />
      </summary>
      <p className="mb-2 text-sm text-ink-mute">{m.silinenlerAciklama(SILINENLER_GUN)}</p>
      <ul className="divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line">
        {sayimlar.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3" data-silinen-sayim={x.id}>
            <div className="min-w-0 flex-1 basis-56">
              <Link href={`${MAGAZA_SAYIM_YOLU}/${x.id}`} className="inline-flex min-h-11 items-center font-medium text-accent-ink underline underline-offset-2">
                {sm.belgeAdi(x.id)}
              </Link>
              <p className="text-xs text-ink-mute">
                <Zaman iso={x.silindi} yerel={yerel} />
                {x.kim ? ` · ${m.kim(x.kim)}` : ""}
              </p>
              <p className="mt-0.5 text-xs text-ink-mute">{m.kaldi(x.kalanGun)}</p>
            </div>
            <SayimGeriAl belgeId={x.id} dil={dil} />
          </li>
        ))}
      </ul>
    </details>
  );
}
