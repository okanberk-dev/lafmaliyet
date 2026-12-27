import { ChevronDown, Globe, Plus, Settings2, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { PageSkeleton } from "@/components/ui/misc";
import { subeEklemeMetin } from "@/components/sube-ekleme/metin";
import { SubeEkleme } from "@/components/sube-ekleme/sube-ekleme-client";
import { silinenlerMetin } from "@/components/sube-islemleri/metin";
import { GeriAlDugmesi, KaliciSilDugmesi } from "@/components/sube-islemleri/silinenler";
import { dilYereli, type Dil } from "@/lib/dil";
import { SILINENLER_GUN, silinenSureMetni, silinenSuresiDoldu } from "@/lib/sube-silme";
import { KONSOL_YENI_SUBE_YOLU, konsolSubeYolu } from "@/lib/yonetim-host";
import { konsolSihirbazAdlari } from "@/lib/konsol-sihirbaz-adlari-metin";
import { konsolMetin } from "@/lib/yonetim-metin";
import { createBranch, releaseBranchTill, saveBranchStaff, sendBranchInstall } from "@/server/actions/branches";
import { requireYonetim } from "@/server/auth/dal";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { subeEklemeVerisi, subeSilinenler, type SilinenSube } from "@/server/sube-ekleme";

import { subelerMetin } from "./metin";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => konsolMetin(dil).sekme.subeler.ad, "konsol");

/**
 * Konsol › Şubeler ve kasalar (/yonetim/subeler; docs/planlar/yonetim-konsolu.md › K-A, K-C, › 10 Aralık 2026): yeni
 * şube (ana düğme sihirbaza götürür, /yonetim/yeni-sube; kısa form "Hızlı ekle" olarak en altta, kapalı), kasa durumu,
 * Bilgisayara kur, ilk personel, Kasayı serbest bırak; her şube satırında "Şube işlemleri" (/yonetim/sube/[id]: kapatma,
 * silme, tür, kasa programı, geçiş günü, kasa anahtarı). Online kanallar ayrı listede (kasaları yok). ladmin'deki eski
 * Şube ekleme adresi (/panel/sube-ekleme) asıl yöneticiyi konsolun girişine (Genel durum, /yonetim) yönlendirir. Eylemler
 * asıl yöneticinin işini yalnız konsol oturumuyla kabul eder (requireAnaAdmin, src/server/auth/dal.ts); sayfa ayrıca
 * requireYonetim ister. Dile bağlı metin istek anında çizilen bölümde (docs/DIL.md)
 */
export default function SubelerVeKasalarPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={3} />}>
      <DilKoku>
        <DilliSayfa />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık ve "Yeni şube" kişinin dilinde, şubeler okunurken de görünür */
async function DilliSayfa() {
  const dil = await istekDili();
  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 flex-1 basis-80">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{konsolMetin(dil).sekme.subeler.ad}</h1>
          <p className="mt-1 max-w-[64ch] text-sm leading-6 text-ink-mute">{subelerMetin(dil).aciklama}</p>
        </div>
        {/* Ana eylem: şube açma sihirbazı (tip, ülke, özellikler, sahiplik); kısa form aşağıda "Hızlı ekle" */}
        <ButtonLink href={KONSOL_YENI_SUBE_YOLU} variant="primary" className="max-sm:w-full">
          <Plus className="size-4" aria-hidden="true" /> {konsolSihirbazAdlari(dil)["yeni-sube"].baslik}
        </ButtonLink>
      </div>
      <Suspense fallback={<PageSkeleton rows={3} />}>
        <Icerik />
      </Suspense>
    </>
  );
}

async function Icerik() {
  await requireYonetim();
  const dil = await istekDili();
  const silinenlerP = subeSilinenler();
  const veri = await subeEklemeVerisi();
  const silinenler = await silinenlerP;
  const kanallar = veri.rows.filter((b) => b.kind === "online");
  const m = subelerMetin(dil).kanallar;
  const satir = subeEklemeMetin(dil).liste;
  return (
    <>
    <SubeEkleme
      {...veri}
      kanallar={
        kanallar.length ? (
          <Card>
            <CardHeader icon={<Globe />} title={m.baslik} description={m.aciklama} />
            <ul className="flex flex-col gap-2 px-3 pb-3">
              {kanallar.map((b) => (
                <li key={b.id} id={`sube-${b.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card bg-panel px-4 py-3 text-sm target:ring-2 target:ring-accent/50">
                  <p className="flex min-w-0 flex-1 basis-56 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-semibold break-words text-ink">{b.name}</span>
                    <code className="text-[12px] text-ink-mute">{b.id}</code>
                    {b.active ? null : <Badge tone="amber">{satir.kapali}</Badge>}
                  </p>
                  <ButtonLink href={konsolSubeYolu(b.id)} size="sm" variant="secondary" className="max-sm:w-full" aria-label={satir.islemlerEtiketi(b.name)}>
                    <Settings2 className="size-4" aria-hidden="true" /> {satir.islemler}
                  </ButtonLink>
                </li>
              ))}
            </ul>
          </Card>
        ) : null
      }
      createAction={createBranch}
      installAction={sendBranchInstall}
      staffAction={saveBranchStaff}
      releaseAction={releaseBranchTill}
    />
    {silinenler.length ? <Silinenler rows={silinenler} now={new Date()} dil={dil} /> : null}
    </>
  );
}

/**
 * Silinenler (docs/SUBE.md › Şube işlemleri › Silme): ana listede olmayan, kayıtları duran şubeler; katlanır bölüm, en son
 * silinen önce. Okuyanın dilinde (docs/DIL.md). Satırda ad, silinme tarihi, kalan gün (süre dolunca "Kalıcı silinebilir"), Geri al, Kalıcı sil ve şubenin
 * sayfası
 */
function Silinenler({ rows, now, dil }: { rows: SilinenSube[]; now: Date; dil: Dil }) {
  const m = silinenlerMetin(dil).liste;
  return (
    <details id="silinenler" className="group mt-6 rounded-card bg-panel target:ring-2 target:ring-accent/50">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-5 py-3 text-sm font-semibold text-ink">
        <Trash2 className="size-4 text-ink-mute" aria-hidden="true" />
        {m.baslik}
        <Badge tone="gray">{rows.length}</Badge>
        <ChevronDown className="ml-auto size-4 text-ink-mute transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <p className="px-5 pb-2 text-[13px] text-ink-mute">
        {m.aciklama(SILINENLER_GUN)}
      </p>
      <ul className="flex flex-col gap-2 px-3 pb-3">
        {rows.map((b) => {
          const doldu = silinenSuresiDoldu(b.deletedAt, now);
          return (
            <li key={b.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card bg-surface px-4 py-3 text-sm">
              <div className="min-w-0 flex-1 basis-56">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold break-words text-ink">{b.name}</span>
                  <code className="text-[12px] text-ink-mute">{b.id}</code>
                </p>
                <p className="mt-0.5 text-[13px] text-ink-mute">
                  {m.silindi(gunYaz(b.deletedAt, dil), b.deletedBy)}{" "}
                  <span className={doldu ? "font-medium text-ink" : undefined}>{silinenSureMetni(b.deletedAt, now, dil)}</span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2 max-sm:w-full">
                <GeriAlDugmesi id={b.id} name={b.name} />
                <KaliciSilDugmesi id={b.id} name={b.name} />
                <ButtonLink href={konsolSubeYolu(b.id)} size="sm" variant="ghost" className="max-sm:w-full" aria-label={m.ayrintiEtiket(b.name)}>
                  {m.ayrinti}
                </ButtonLink>
              </div>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

/** "17 Aralık 2026", "17 December 2026" (İstanbul günü) */
function gunYaz(d: Date, dil: Dil): string {
  return new Intl.DateTimeFormat(dilYereli(dil), { timeZone: "Europe/Istanbul", day: "numeric", month: "long", year: "numeric" }).format(d);
}
