import "server-only";

import { ArrowLeftRight, ChevronRight, LayoutGrid, PackageMinus, PackagePlus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { GercekOlduNotu } from "@/components/magaza/deneme-uyarisi";
import { FisEylemleri } from "@/components/magaza/fis-eylemleri";
import { FisTamamla } from "@/components/magaza/fis-tamamla";
import { TelefondakiKuyruklar } from "@/components/magaza/telefondaki-kuyruklar";
import { Zaman } from "@/components/magaza/zaman";
import { PageHeader } from "@/components/panel/page-header";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { fisDurumu, fisEylemleriOf, type FisTuru } from "@/lib/perakende/mal-kabul";
import { depoBolumuMetinleri } from "@/lib/perakende/depo-bolumu-metin";
import { kasadaYokMetinleri } from "@/lib/perakende/kasada-yok-metin";
import { fisMetinleri } from "@/lib/perakende/mal-kabul-metin";
import { belgeYolu, fisYolu, MAGAZA_BOLUMLER_ARASI_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { onayMetinleri } from "@/lib/perakende/sayim-onay-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import type { CurrentUser } from "@/server/auth/dal";
import { tasimaDepolari } from "@/server/perakende/depo-bolumu";
import { beklenenGorur, belgeleriListele, type BelgeOzeti } from "@/server/perakende/stok-belgesi";

import { depoKapisi, MagazaKapali, magazaKapisi, stokKisisiOf } from "../sayim/kapi";
import { DURUM_TONU, fisAltSatiri } from "./ortak";

/**
 * Mağazanın mal kabulleri, stok çıkışları ya da depo transferleri (KP-49; İç depolar): durum rozeti, kaynak ya da neden
 * (transferde "Kaynak → Hedef"), belge numarası, tedarikçi, açan, an, ürün ve adet; belgenin yeri depoysa adı rozette;
 * onaylanmış belgede kasa bekliyorsa nedeni. "Mal kabul aç" / "Stok çıkışı aç" / "Transfer aç". Satırın eylemleri duruma ve
 * yetkiye göre: Tamamla (mal kabulde ve transferde `stok.say`, çıkışta `stok.onay`), yetkiliye İptal ve Geri çek. Stok,
 * beklenen ve kasa bakiyesi yok. Depo transferi ayrıca İç depolar özelliği açıkken (depoKapisi). Sunucu her eylemi yeniden denetler
 */
export function FisListesiSayfasi({ tur }: { tur: FisTuru }) {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <Icerik tur={tur} />
    </Suspense>
  );
}

/** Türün simgesi */
const IKON: Record<FisTuru, LucideIcon> = { mal_kabul: PackagePlus, cikis: PackageMinus, transfer: ArrowLeftRight };

async function Icerik({ tur }: { tur: FisTuru }) {
  const kapi = await magazaKapisi();
  const k = tur === "transfer" ? depoKapisi(kapi) : kapi;
  const tm = fisMetinleri(k.dil).tur[tur];
  const yol = fisYolu(tur);
  if (!k.acik)
    return (
      <>
        <PageHeader title={tm.baslik} path={yol} role={k.me.role} dil={k.dil} />
        <MagazaKapali dil={k.dil} neden={k.neden} tur={tur} />
      </>
    );
  const [{ belgeler }, bolumlu] = await Promise.all([
    belgeleriListele(stokKisisiOf(k.me), k.sube.id, { tur, sayfaBoyu: 50 }),
    // Aynı deponun içinde yer değiştirmek transfer değildir: bölümü olan depo varken o ekrana bağlantı
    tur === "transfer" ? tasimaDepolari(stokKisisiOf(k.me), k.sube.id).then((l) => l.length > 0) : false,
  ]);
  const Ikon = IKON[tur];
  const yeni = (
    <ButtonLink href={`${yol}/yeni`} variant="primary" size="lg" data-fis-yeni="">
      <Ikon size={18} aria-hidden="true" />
      {tm.yeni}
    </ButtonLink>
  );
  const eylem = bolumlu ? (
    <>
      <ButtonLink href={MAGAZA_BOLUMLER_ARASI_YOLU} variant="secondary" size="lg" data-bolumler-arasi-ac="">
        <LayoutGrid size={18} aria-hidden="true" />
        {depoBolumuMetinleri(k.dil).tasima.ac}
      </ButtonLink>
      {yeni}
    </>
  ) : (
    yeni
  );
  return (
    <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
      <div lang={k.dil}>
        <PageHeader title={tm.baslik} path={yol} role={k.me.role} dil={k.dil} description={`${k.sube.name} · ${tm.listeAciklama}`} actions={eylem} />
        <TelefondakiKuyruklar kisiId={k.me.id} sube={k.sube.id} dil={k.dil} className="mb-4" />
        {belgeler.length === 0 ? (
          <EmptyState icon={<Ikon size={22} aria-hidden="true" />} title={tm.bos} description={tm.bosAciklama} />
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line" data-fis-listesi={tur}>
            {belgeler.map((b) => (
              <Satir key={b.id} b={b} tur={tur} me={k.me} sube={k.sube.id} dil={k.dil} yerel={k.yerel} />
            ))}
          </ul>
        )}
      </div>
    </DilKoku>
  );
}

function Satir({ b, tur, me, sube, dil, yerel }: { b: BelgeOzeti; tur: FisTuru; me: CurrentUser; sube: string; dil: SubeDili; yerel: string }) {
  const fm = fisMetinleri(dil);
  const om = onayMetinleri(dil);
  const yetkili = beklenenGorur(me.role);
  const d = fisDurumu(tur, b.durum, { yetkili, urun: b.netUrun, egitim: b.egitim });
  const bekleme = b.kasadaYok ? kasadaYokMetinleri(dil).listede(b.kasadaYok) : b.durum === "onaylandi" && b.kasaDurumu ? (om.kasaBekliyor[b.kasaDurumu.neden] ?? null) : null;
  return (
    <li data-fis-satiri={b.id} data-durum={b.durum} data-fis-durumu={d}>
      <Link
        href={belgeYolu(tur, b.id)}
        className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-sunken focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium text-ink">{fm.tur[tur].belgeAdi(b.id)}</span>
            <Badge tone={DURUM_TONU[d]}>{fm.durum[d]}</Badge>
            {tur !== "transfer" && b.depo ? (
              <span data-belge-yeri={b.depo.id}>
                <Badge tone="gray">{b.depo.ad}</Badge>
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-ink-mute [overflow-wrap:anywhere]">{fisAltSatiri(b, tur, dil)}</p>
          <p className="mt-0.5 text-xs text-ink-mute">
            <Zaman iso={b.acildi} yerel={yerel} /> · {b.adet > 0 ? fm.urunAdet(b.netUrun, b.adet) : fm.okutmaYok}
            {b.bilinmeyen > 0 ? ` · ${fm.bilinmeyenVar(b.bilinmeyen, b.bilinmeyenAdet)}` : ""}
          </p>
          {b.gercekOldu ? (
            <p className="mt-0.5 text-xs text-ink-mute">
              <GercekOlduNotu iso={b.gercekOldu} yerel={yerel} dil={dil} />
            </p>
          ) : null}
          {b.yazilmayanVar ? (
            <p className="mt-0.5 text-xs text-warn" data-yazilmayan-var="">
              {om.yazilmayan.var}
            </p>
          ) : null}
          {bekleme ? (
            <p className="mt-0.5 text-xs text-warn [overflow-wrap:anywhere]" data-kasa-bekliyor="">
              {bekleme}
            </p>
          ) : null}
        </div>
        <ChevronRight size={18} className="shrink-0 text-ink-mute" aria-hidden="true" />
      </Link>
      <SatirEylemleri b={b} tur={tur} me={me} sube={sube} dil={dil} />
    </li>
  );
}

/** Satırın eylemleri (bağlantının dışında: düğme bağlantının içinde olmaz) */
function SatirEylemleri({ b, tur, me, sube, dil }: { b: BelgeOzeti; tur: FisTuru; me: CurrentUser; sube: string; dil: SubeDili }) {
  const om = onayMetinleri(dil);
  const eylemler = fisEylemleriOf(tur, b.durum, me.role);
  const tamamla = eylemler.includes("tamamla") && b.netUrun > 0;
  const obur = eylemler.some((e) => e !== "tamamla");
  const uygulandi = b.durum === "uygulandi";
  if (!tamamla && !obur && !uygulandi) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 pb-3" data-satir-eylemleri="">
      {tamamla ? <FisTamamla tur={tur} belgeId={b.id} surum={b.surum} sube={sube} kisiId={me.id} dil={dil} yetkili={beklenenGorur(me.role)} yer="liste" /> : null}
      {obur ? <FisEylemleri tur={tur} belgeId={b.id} surum={b.surum} durum={b.durum} dil={dil} yer="liste" /> : null}
      {uygulandi ? <span className="text-xs text-ink-mute">{om.geriCekilemez}</span> : null}
    </div>
  );
}
