import { CircleCheck, CircleDashed, Clock3, ExternalLink, KeyRound, MonitorCheck, MonitorDown, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { kasaUcuIletisi, kurulumlariEsle } from "@/lib/asilpos/kasa-guncelleme";
import { kasaDurumMetni, type KasaDurumu } from "@/lib/asilpos/kasa-durumu";
import { merkezUrl } from "@/lib/yonetim-host";
import { konsolMetin } from "@/lib/yonetim-metin";
import { kasaListesi } from "@/server/asilpos/kasa-guncelleme";
import { loadKasaDurumlari } from "@/server/asilpos/kasa-durumu";
import { requireYonetim } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";
import { getDb } from "@/server/db";
import { istekDili, sayfaBasligi } from "@/server/dil";

import { KasaGuncellemeListesi, type KasaSatiri } from "./kasa-guncelleme";
import { lisansMetin } from "./lisans-metin";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => konsolMetin(dil).sekme.lisans.ad, "konsol");

const DURUM_TONU: Record<KasaDurumu["durum"], "green" | "blue" | "gray"> = { kurulu: "green", bekliyor: "blue", yok: "gray" };
/** Hapın simgesi: renk tek başına anlam taşımaz */
const DURUM_SIMGESI: Record<KasaDurumu["durum"], LucideIcon> = { kurulu: CircleCheck, bekliyor: Clock3, yok: CircleDashed };

/**
 * Konsol › Lisans ve güncelleme (docs/planlar/yonetim-konsolu.md › K-A): Merkez'e bağlantı ve kısa açıklama, şubelerin
 * kasa durumu özeti (salt okunur; değişiklikler Şubeler ve kasalar sekmesinde) ve kasaların güncellemesi (O1: Merkez'in
 * kasa satırları, "Şimdi güncelle", sürüm sabitleme; AsilPOS Uzaktan'ın imzalı kasa ucuyla, ayrı Suspense: Uzaktan yavaşsa
 * sayfanın kalanı bekletilmez). Dile bağlı metin istek anında çizilen bölümde (docs/DIL.md)
 */
export default function LisansPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={2} />}>
      <DilKoku>
        <DilliSayfa />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde, içerik okunurken de görünür */
async function DilliSayfa() {
  const dil = await istekDili();
  return (
    <>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{konsolMetin(dil).sekme.lisans.ad}</h1>
        <p className="mt-1 max-w-[60ch] text-sm leading-6 text-ink-mute">{lisansMetin(dil).aciklama}</p>
      </div>
      <Suspense fallback={<PageSkeleton rows={2} />}>
        <Icerik />
      </Suspense>
      <div className="mt-5">
        <Suspense fallback={<PageSkeleton rows={2} />}>
          <KasaGuncellemeleri />
        </Suspense>
      </div>
    </>
  );
}

async function Icerik() {
  await requireYonetim();
  const dil = await istekDili();
  const m = lisansMetin(dil);
  const db = getDb();
  // Silinenler'deki şube listede yok (Şubeler ve kasalar › Silinenler)
  const subeler = (await listBranches(db)).filter((b) => b.kind === "fiziksel" && !b.deletedAt).sort((a, b) => Number(b.active) - Number(a.active));
  const durum = await loadKasaDurumlari(
    subeler.map((b) => b.id),
    db,
  );
  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardHeader
          icon={<KeyRound />}
          title={m.merkez.baslik}
          description={m.merkez.aciklama}
          actions={
            <a href={merkezUrl()} target="_blank" rel="noopener noreferrer" className={buttonClass("primary", "sm")}>
              {m.merkez.ac}
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
          }
          actionsClassName="max-sm:w-full"
        />
      </Card>
      <Card>
        <CardHeader icon={<MonitorCheck />} title={m.subeler.baslik} description={m.subeler.aciklama} />
        {subeler.length ? (
          <ul className="flex flex-col gap-2 px-3 pb-3">
            {subeler.map((b) => {
              const d = durum[b.id] ?? { durum: "yok" };
              const Simge = DURUM_SIMGESI[d.durum];
              return (
                <li key={b.id} className="flex min-h-[52px] flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-card bg-panel px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">
                      {b.name}
                      {b.active ? null : <span className="ml-2 text-[13px] font-normal text-ink-mute">{m.subeler.kapali}</span>}
                    </p>
                    <p className="text-[13px] text-ink-mute">{kasaDurumMetni(d, dil)}</p>
                  </div>
                  <Badge tone={DURUM_TONU[d.durum]}>
                    <Simge className="size-3.5" aria-hidden="true" />
                    {m.subeler.durum[d.durum]}
                  </Badge>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState title={m.subeler.yok} description={m.subeler.yokNot} />
        )}
      </Card>
    </div>
  );
}

/**
 * Kasaların güncellemesi (O1): AsilPOS Merkez'deki kurulumlar, panel şubesiyle şube koduyla eşlenmiş (`sube`); şube
 * başına en son görülen kurulum güncel, öbürleri "Eski kurulum" (düğmesiz); eşleşmeyen kasa en sonda, düğmesiz. Eylem
 * aynı eşlemeyi sunucuda yeniden yapar. Uzaktan'a ulaşılamazsa yalnız bu kart nedenini söyler
 */
async function KasaGuncellemeleri() {
  await requireYonetim();
  const dil = await istekDili();
  const m = lisansMetin(dil).kasalar;
  const [r, tum] = await Promise.all([kasaListesi(), listBranches(getDb())]);
  // Eylemle aynı: kasası olan yalnız fiziksel şube, Silinenler'deki hariç (src/server/actions/kasa-guncelleme.ts hedefKasa)
  const subeler = tum.filter((b) => b.kind === "fiziksel" && !b.deletedAt);
  const baslik = <CardHeader icon={<MonitorDown />} title={m.baslik} description={m.aciklama} />;
  if (!r.ok) {
    return (
      <Card>
        {baslik}
        <div className="px-5 pb-5">
          <Notice tone="warn" size="sm" title={m.alinamadi} text={kasaUcuIletisi(r.error)[dil]} />
        </div>
      </Card>
    );
  }
  const ad = new Map(subeler.map((b) => [b.id, b.name]));
  const satirlar: KasaSatiri[] = kurulumlariEsle(r.liste.kurulumlar, subeler)
    .map((e) => ({ kurulum: e.kurulum, sube: e.subeId ? (ad.get(e.subeId) ?? e.subeId) : null, eski: e.eski }))
    .sort(
      (a, b) =>
        Number(a.sube === null) - Number(b.sube === null) ||
        (a.sube ?? "").localeCompare(b.sube ?? "", "tr") ||
        Number(a.eski) - Number(b.eski) ||
        (b.kurulum.lastSeen ?? 0) - (a.kurulum.lastSeen ?? 0),
    );
  return (
    <Card>
      {baslik}
      {r.liste.enYeni ? <p className="px-5 pb-3 text-[13px] text-ink-mute">{m.sonSurum(r.liste.enYeni.version)}</p> : null}
      {satirlar.length ? (
        <KasaGuncellemeListesi satirlar={satirlar} enYeni={r.liste.enYeni} surumler={r.liste.surumler} />
      ) : (
        <EmptyState title={m.yok} description={m.yokNot} />
      )}
    </Card>
  );
}
