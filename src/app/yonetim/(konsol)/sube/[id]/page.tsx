import { ArrowLeft, CalendarClock, CircleCheck, CircleDashed, Clock3, Store, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { AsilposSwitchDayForm } from "@/components/sube-islemleri/gecis-gunu";
import { AsilposBranchCard, AsilposOldSecretCard } from "@/components/sube-islemleri/kasa-anahtari";
import { UzaktanAnahtariNotu } from "@/components/sube-islemleri/uzaktan-anahtari";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { PageSkeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { gecisGunuMetin } from "@/lib/asilpos/gecis-metin";
import { canliBaslik } from "@/lib/asilpos/kasa-acilis";
import { kasaDurumMetni, type KasaDurumu } from "@/lib/asilpos/kasa-durumu";
import { BRANCH_ID_PATTERN, type BranchRow } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { cozHata } from "@/lib/dil/hata";
import { subeListeMetin } from "@/lib/sube-liste-metin";
import { paraBirimiAdi } from "@/lib/sube-sihirbazi";
import { subeSilmeMetin } from "@/lib/sube-silme-metin";
import { IS_TURU_BILGISI, isSektor, isTuruOf, SAHIPLIK_ADI, SEKTOR_BILGISI, SUBE_DILI_ADI, isSubeDili, paraBirimiOf, ulkeOf } from "@/lib/sube-tipi";
import { KONSOL_SUBELER_YOLU } from "@/lib/yonetim-host";
import { konsolMetin } from "@/lib/yonetim-metin";
import { tekAcikSubesiOlanlar } from "@/lib/yonetici-kapsami";
import { requireYonetim } from "@/server/auth/dal";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { subeIslemVerisi, type SubeIslemVerisi } from "@/server/sube-islemleri";
import { subeYoneticileriVerisi } from "@/server/yonetici-hesaplari";

import { subeSayfasiMetin } from "./metin";
import { DurumKarti, KasaProgramiKarti, SilinenKarti, SilKarti } from "./sube-islemleri";
import { SubeninYoneticileri } from "./sube-yoneticileri";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => subeSayfasiMetin(dil).sekme, "konsol");

/**
 * Yönetim konsolu › Şubeler ve kasalar › şube (docs/SUBE.md › Şube işlemleri; docs/planlar/yonetim-konsolu.md › K-A):
 * şubeyi kapatma ve yeniden açma, tür ve kasa programı, AsilPOS'a geçiş günü, kasa anahtarını döndürme ve silme, eski
 * anahtarı silme, şubeyi silme. Var olan sunucu eylemleri (updateBranch, saveAsilposSwitchDay, saveAsilposSecret,
 * deleteBranch; requireAnaAdmin yalnız konsol oturumunu kabul eder) ve ladmin'le ortak bileşenler
 * (src/components/sube-islemleri). Her yıkıcı işlem onaylı, kasa anahtarı parolayla; son günlerde kasadan gün sonu gelen
 * şubede (canlı) sayfanın başında ve pencerelerde kırmızı uyarı. Geniş ekranda iki sütun (ayarlar solda, şube tipi
 * sağda); altında şubenin yöneticileri (src/server/actions/yonetici-kapsami.ts); kapatma ve silme sayfanın sonunda ayrı bölümde. Sayfa requireYonetim ister.
 * Dile bağlı her metin istek anında çizilen bölümde (docs/DIL.md)
 */
export default function SubeIslemleriPage({ params }: PageProps<"/yonetim/sube/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton rows={4} />}>
      <DilKoku>
        <DilliSayfa params={params} />
      </DilKoku>
    </Suspense>
  );
}

/** Geri bağlantısı kişinin dilinde, şube okunurken de görünür */
async function DilliSayfa({ params }: { params: PageProps<"/yonetim/sube/[id]">["params"] }) {
  const dil = await istekDili();
  return (
    <>
      <div className="mb-4">
        <ButtonLink href={KONSOL_SUBELER_YOLU} variant="ghost" size="sm" className="-ml-3.5">
          <ArrowLeft className="size-3.5" aria-hidden /> {konsolMetin(dil).sekme.subeler.ad}
        </ButtonLink>
      </div>
      <Suspense fallback={<PageSkeleton rows={4} />}>
        <Icerik params={params} />
      </Suspense>
    </>
  );
}

async function Icerik({ params }: { params: PageProps<"/yonetim/sube/[id]">["params"] }) {
  const me = await requireYonetim();
  const { id } = await params;
  if (!BRANCH_ID_PATTERN.test(id)) notFound();
  const dil = await istekDili();
  const v = await subeIslemVerisi(id, undefined, undefined, dil);
  if (!v) notFound();
  const { branch } = v;
  const m = subeSayfasiMetin(dil);
  const adlar = subeListeMetin(dil);
  const gecisMetni = gecisGunuMetin(dil).kart;
  // Silinenler'deki şube: yalnız Silinenler durumu (geri al, kayıtları indir); kasa, ayar ve kapatma yok
  if (branch.deletedAt) {
    return (
      <div className="flex flex-col gap-5">
        <h1 className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-2xl font-semibold tracking-tight text-ink">
          {branch.name}
          <Badge tone="red">{m.silindi}</Badge>
        </h1>
        <div className="max-w-2xl">
          <SilinenKarti branch={{ ...branch, deletedAt: branch.deletedAt }} deletedBy={v.silen} />
        </div>
      </div>
    );
  }
  const yon = await subeYoneticileriVerisi(branch.id, me.id);
  const canli = v.canli ? canliBaslik(branch.name, dil) : null;
  const silinemez = v.silinemez === null ? null : silinmemeNedeni(v.silinemez, branch.name, dil);
  const KasaSimgesi = v.kasa ? KASA_SIMGESI[v.kasa.durum] : null;
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-2xl font-semibold tracking-tight text-ink">
          {branch.name}
          {branch.active ? null : <Badge tone="amber">{m.kapali}</Badge>}
        </h1>
        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[13px] text-ink-mute">
          <code className="text-[13px]">{branch.id}</code>
          <Badge tone="gray">{adlar.tur[branch.kind]}</Badge>
          <Badge tone="gray">{m.kasaProgrami(adlar.kasa[branch.posSource])}</Badge>
          {v.kasa && KasaSimgesi ? (
            <Badge tone={KASA_TONU[v.kasa.durum]} className="max-w-full whitespace-normal">
              <KasaSimgesi className="size-3.5 shrink-0" aria-hidden="true" />
              {kasaDurumMetni(v.kasa, dil)}
            </Badge>
          ) : null}
        </p>
      </div>
      {canli ? <Notice tone="bad" title={canli} text={m.canliUyari} /> : null}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
        {/* Şube tipi (salt okunur): dar ekranda önce, geniş ekranda sağ sütunda */}
        <div className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-20 lg:order-last">
          <SubeTipiKarti branch={branch} sahip={v.sahip} dil={dil} />
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <KasaProgramiKarti key={`${branch.kind}:${branch.posSource}`} branch={branch} rows={v.rows} canli={canli} />
          {v.gecis ? (
            <Card id="gecis-gunu">
              <CardHeader icon={<CalendarClock />} title={gecisMetni.baslik} description={gecisMetni.aciklama} />
              <div className="px-5 pb-5">
                <AsilposSwitchDayForm branchId={branch.id} {...v.gecis} />
              </div>
            </Card>
          ) : branch.kind === "fiziksel" ? (
            <Notice tone="neutral" size="sm" title={gecisMetni.asilposDegil} />
          ) : null}
          {v.asilpos ? (
            <AsilposBranchCard data={v.asilpos} yer="konsol" canli={canli} />
          ) : v.eskiAnahtar ? (
            <AsilposOldSecretCard branchId={branch.id} yer="konsol" />
          ) : null}
          {/* Mağaza ve yurt dışı şubesi: şubenin kendi Uzaktan anahtarı bekleniyor ya da gidiyor */}
          <UzaktanAnahtariNotu uzaktan={v.uzaktan} ekran="sube" />
        </div>
      </div>
      {/* Şubenin yöneticileri (docs/ROLLER.md › Şubelerle sınırlı yönetici): buradan eklenen yönetici yalnız bu şubeyi görür */}
      <SubeninYoneticileri sube={{ id: branch.id, name: branch.name, active: branch.active, ingilizce: branch.locale === "en" }} v={yon} />
      {/* Kapatma ve silme ayrı bölümde, sayfanın sonunda: ikisi de onay ister (canlı şubede pencerede kırmızı uyarı) */}
      <section aria-labelledby="kapatma-silme" className="mt-3 flex flex-col gap-3 border-t border-line pt-6">
        <div>
          <h2 id="kapatma-silme" className="text-base font-semibold tracking-tight text-ink">
            {m.kapatmaVeSilme.baslik}
          </h2>
          <p className="mt-0.5 text-[13px] text-ink-mute">{m.kapatmaVeSilme.aciklama}</p>
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          <DurumKarti branch={branch} rows={v.rows} canli={canli} girisYapamayacaklar={tekAcikSubesiOlanlar(yon.sinirli, branch.id)} />
          <SilKarti branch={branch} silinemez={silinemez} kayit={v.kayit} canli={canli} />
        </div>
      </section>
    </div>
  );
}

/** Şubenin silinmeme nedeni okuyanın dilinde: sabit kayıt (branchDeleteError) ya da ayarı başka şubece kullanılan şube */
function silinmemeNedeni(neden: string, sube: string, dil: Dil): string {
  return neden === subeSilmeMetin.tr.silinemez(sube) ? subeSilmeMetin(dil).silinemez(sube) : cozHata(neden, dil);
}

const KASA_TONU: Record<KasaDurumu["durum"], "green" | "blue" | "gray"> = { kurulu: "green", bekliyor: "blue", yok: "gray" };
const KASA_SIMGESI: Record<KasaDurumu["durum"], LucideIcon> = { kurulu: CircleCheck, bekliyor: Clock3, yok: CircleDashed };

/**
 * Şube tipi (KP-2; salt okunur): ülke, para birimi, iş türü, sektör, dil, sahiplik; franchise şubede sahibin adı ve
 * e-postası (subeIslemVerisi ayrı okur; konsol yalnız asıl yöneticiye açık). Okunmamış alan bugünkü varsayılan
 * (TR, TRY, kafe, tr, kendi). Şubeyi açarken sihirbazda seçilir; ülke, para birimi ve iş türü ilk satıştan sonra değişmez
 */
function SubeTipiKarti({ branch, sahip, dil }: { branch: BranchRow; sahip: SubeIslemVerisi["sahip"]; dil: Dil }) {
  const m = subeSayfasiMetin(dil).tip;
  const ulke = ulkeOf(branch.country);
  const isTuru = isTuruOf(branch.businessType);
  const para = branch.currency === "TRY" || branch.currency === "KES" ? branch.currency : paraBirimiOf(ulke.kod);
  const satirlar: [string, string][] = [
    [m.ulke, ulke.ad[dil]],
    [m.paraBirimi, paraBirimiAdi(para, dil)],
    [m.isTuru, IS_TURU_BILGISI[isTuru].ad[dil]],
    [m.sektor, isSektor(branch.sector) ? SEKTOR_BILGISI[branch.sector].ad[dil] : m.sektorYok],
    [m.dil, SUBE_DILI_ADI[isSubeDili(branch.locale) ? branch.locale : "tr"][dil]],
    [m.sahiplik, SAHIPLIK_ADI[branch.ownership === "franchise" ? "franchise" : "kendi"][dil]],
    // Franchise şubede sahibin adı ve e-postası (yalnız bu sayfada okunur; şube listesinde yok)
    ...(sahip
      ? ([
          [m.sahipAdi, sahip.ad ?? m.yazilmadi],
          [m.sahipEposta, sahip.eposta ?? m.yazilmadi],
        ] as [string, string][])
      : []),
  ];
  return (
    <Card id="sube-tipi">
      <CardHeader icon={<Store />} title={m.baslik} description={m.aciklama} />
      <dl className="grid gap-x-6 border-t border-line px-5 py-3 text-sm sm:grid-cols-2 lg:grid-cols-1">
        {satirlar.map(([k, val]) => (
          <div
            key={k}
            className="flex min-h-11 items-center justify-between gap-3 border-b border-line py-2 last:border-b-0 sm:[&:nth-last-child(2)]:border-b-0 lg:[&:nth-last-child(2)]:border-b"
          >
            <dt className="text-ink-mute">{k}</dt>
            <dd className="min-w-0 text-right font-medium wrap-anywhere text-ink">{val}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
