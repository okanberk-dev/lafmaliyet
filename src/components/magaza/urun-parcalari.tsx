import { EyeOff } from "lucide-react";
import { Fragment } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { icDepoMetinleri } from "@/lib/perakende/ic-depo-metin";
import { niteliklerOzeti, type UrunNiteligi } from "@/lib/perakende/katalog";
import { kartRaflari, rafTarihi, type RafYeri } from "@/lib/perakende/raf-yeri";
import { anMetni, miktarMetni, type StokGorunumu } from "@/lib/perakende/urun-ekrani";
import { birimAdi, fiyatMetni, urunMetinleri } from "@/lib/perakende/urun-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";

import { BolumPaylari, BolumTasiBaglantisi, EksiBolumsuzNotu, MagazaAcikNotu, MagazaPaylari } from "./bolum-paylari";

/*
 * Ürün ekranlarının ortak parçaları (KP-23): fiyat (liste fiyatı üstü çizili), durum rozetleri, nitelikler ve son bilinen
 * stok. Sunucu ve istemci bileşeni ikisi de kullanır (saf, durum yok). Metinler şubenin dilinde, fiyat şubenin para biriminde
 */

export interface Bicim {
  dil: SubeDili;
  yerel: string;
  currency: string;
  /** Şubenin saat dilimi (stok anı) */
  saatDilimi: string;
}

/** Satış fiyatı ve (varsa) liste fiyatı üstü çizili */
export function Fiyat({ fiyat, liste, b, className, buyuk }: { fiyat: number; liste: number | null; b: Bicim; className?: string; buyuk?: boolean }) {
  const m = urunMetinleri(b.dil);
  return (
    <span className={cn("inline-flex flex-wrap items-baseline gap-x-2 tabular", className)} data-fiyat={fiyat}>
      <span className={cn("font-semibold text-ink", buyuk ? "text-2xl" : "text-sm")}>{fiyatMetni(fiyat, b.currency, b.yerel)}</span>
      {liste != null && liste !== fiyat ? (
        <s className={cn("text-ink-mute", buyuk ? "text-base" : "text-xs")} data-liste-fiyati={liste} aria-label={`${m.listeFiyati}: ${fiyatMetni(liste, b.currency, b.yerel)}`}>
          {fiyatMetni(liste, b.currency, b.yerel)}
        </s>
      ) : null}
    </span>
  );
}

/** Satışta / satış dışı / arşivde rozeti */
export function DurumRozeti({ aktif, arsivlendi, dil }: { aktif: boolean; arsivlendi: string | null; dil: SubeDili }) {
  const m = urunMetinleri(dil);
  const [tur, tone, metin] = arsivlendi ? (["arsiv", "gray", m.rozet.arsiv] as const) : aktif ? (["satista", "green", m.rozet.satista] as const) : (["satis_disi", "amber", m.rozet.satisDisi] as const);
  return (
    <span className="inline-flex" data-rozet={tur}>
      <Badge tone={tone}>{metin}</Badge>
    </span>
  );
}

/** Nitelikler (renk, ebat): "Beige · 200x220" */
export function Nitelikler({ n, className }: { n: readonly UrunNiteligi[]; className?: string }) {
  const metin = niteliklerOzeti(n);
  if (!metin) return null;
  return (
    <span className={cn("text-sm text-ink-soft", className)} data-nitelikler="">
      {metin}
    </span>
  );
}

/**
 * Son bilinen stok: adet ve kasanın bildirdiği an (şubenin saat diliminde); kör sayımda "Sayım sürüyor: stok gizli" (adet
 * yanıta hiç girmedi); kasa bildirmediyse ya da ürün özette yoksa cümlesi. İç depolar: yanıtta dağılım varsa (Ürün bul) adedin
 * altında "Mağaza 4 · Arka depo 12". Sayı kasanın deneme özetindense "Deneme stoğu" rozeti her yerde, kısa satırda da. `tasi` (ürün): bölümlü deponun altında bölümler arası taşımanın bağlantıları; düğmenin
 * içindeki satırda verilmez
 */
export function StokBilgisi({ stok, birim, b, kisa, tasi, className }: { stok: StokGorunumu; birim: string; b: Bicim; kisa?: boolean; tasi?: number; className?: string }) {
  const m = urunMetinleri(b.dil);
  const deneme =
    (stok.durum === "adet" || stok.durum === "ozette_yok") && stok.deneme ? (
      <span className="inline-flex" data-deneme="">
        <Badge tone="amber">{m.denemeStogu}</Badge>
      </span>
    ) : null;
  if (stok.durum === "gizli")
    return (
      <span className={cn("inline-flex items-center gap-1.5 text-sm text-ink-mute", className)} data-stok="gizli">
        <EyeOff size={14} aria-hidden="true" />
        {m.stokGizli}
      </span>
    );
  if (stok.durum === "adet")
    return (
      <span className={cn("flex flex-col", className)} data-stok="adet" data-miktar={stok.miktar}>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className={cn("font-semibold text-ink tabular", kisa ? "text-sm" : "text-xl")}>{m.stokAdet(miktarMetni(stok.miktar, b.yerel), birimAdi(birim, b.dil, true, stok.miktar))}</span>
          {deneme}
        </span>
        {stok.dagilim ? (
          <span className={cn("text-ink-soft tabular [overflow-wrap:anywhere]", kisa ? "text-xs" : "text-sm")} data-dagilim="">
            <span className="sr-only">{icDepoMetinleri(b.dil).yer.dagilim}: </span>
            {stok.dagilim.magazaBolumleri && !stok.dagilim.depolar.length ? null : `${icDepoMetinleri(b.dil).yer.magaza} ${miktarMetni(stok.dagilim.magaza, b.yerel)}`}
            {stok.dagilim.magazaBolumleri?.bolumler.length ? (
              <>
                {stok.dagilim.depolar.length ? " (" : ""}
                <MagazaPaylari d={stok.dagilim.magazaBolumleri} dil={b.dil} yerel={b.yerel} />
                {stok.dagilim.depolar.length ? ")" : ""}
              </>
            ) : null}
            {stok.dagilim.depolar.map((d) => (
              <Fragment key={d.id}>
                {" · "}
                {d.ad} {miktarMetni(d.miktar, b.yerel)}
                {d.bolumler ? (
                  <>
                    {" ("}
                    <BolumPaylari paylar={d.bolumler} dil={b.dil} yerel={b.yerel} />
                    {")"}
                  </>
                ) : null}
              </Fragment>
            ))}
            {stok.dagilim.magazaBolumleri ? <MagazaAcikNotu d={stok.dagilim.magazaBolumleri} dil={b.dil} /> : null}
            {tasi === undefined ? <EksiBolumsuzNotu paylar={stok.dagilim.depolar.flatMap((d) => d.bolumler ?? [])} dil={b.dil} /> : null}
          </span>
        ) : null}
        {tasi !== undefined
          ? stok.dagilim?.depolar.map((d) =>
              d.bolumler ? (
                <Fragment key={d.id}>
                  <EksiBolumsuzNotu paylar={d.bolumler} dil={b.dil} yer={{ depo: d.id, urun: tasi }} />
                  <BolumTasiBaglantisi paylar={d.bolumler} dil={b.dil} yer={{ depo: d.id, urun: tasi }} depoAdi={d.ad} arsiv={d.arsiv} />
                </Fragment>
              ) : null,
            )
          : null}
        {kisa ? null : <span className="text-xs text-ink-mute">{m.kasaBildirdi(anMetni(stok.an, b.yerel, b.saatDilimi))}</span>}
      </span>
    );
  const metin = stok.durum === "bildirilmedi" ? m.stokBildirilmedi : stok.durum === "ozette_yok" ? m.stokOzetteYok : m.stokKapaliKisa;
  return (
    <span className={cn("text-sm text-ink-mute", className)} data-stok={stok.durum}>
      {metin}
      {deneme ? <> {deneme}</> : null}
      {stok.durum === "ozette_yok" && !kisa ? <span className="block text-xs">{m.kasaBildirdi(anMetni(stok.an, b.yerel, b.saatDilimi))}</span> : null}
    </span>
  );
}

/**
 * Ürünün son bilinen yeri (uygulanmış sayımın raf notu ya da bölümü): yer başına en çok üç raf, gerisi "+2", yanında o yerin günü.
 * Mağaza'nın notunda yer adı yazmaz, deponunkinde deponun adı. Miktar yoktur; kör sayımda da görünür. `kisa`: çeşit satırı.
 * `onDuzelt`: her yerin kendi "Düzelt" düğmesi
 */
export function SonYer({ yerler, b, kisa, onDuzelt }: { yerler: readonly RafYeri[] | undefined; b: Bicim; kisa?: boolean; onDuzelt?: (yer: RafYeri) => void }) {
  if (!yerler?.length) return null;
  const m = urunMetinleri(b.dil);
  const satirlar = yerler.map((y) => {
    const { gorunen, fazla } = kartRaflari(y.raflar);
    return { y, yer: y.depoId ?? "magaza", raf: `${y.depoAdi === null ? "" : `${y.depoAdi}: `}${gorunen.join(", ")}${fazla ? ` +${fazla}` : ""}`, tarih: rafTarihi(y.an, b.yerel, b.saatDilimi) };
  });
  if (kisa)
    return (
      <span className="text-xs text-ink-soft [overflow-wrap:anywhere]" data-son-yer="">
        {m.sonYer}: {satirlar.map((x) => `${x.raf} (${x.tarih})`).join(" · ")}
      </span>
    );
  return (
    <div className="flex flex-col gap-1" data-son-yer="">
      <span className="text-xs font-medium text-ink-mute">{m.sonYer}</span>
      {satirlar.map((x) => (
        <div key={x.yer} className="flex items-center justify-between gap-3" data-yer={x.yer}>
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm text-ink">
            <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{x.raf}</span>
            <span className="text-xs text-ink-mute">{m.sonBilgi(x.tarih)}</span>
          </span>
          {onDuzelt ? (
            <Button variant="secondary" size="sm" onClick={() => onDuzelt(x.y)} aria-label={`${m.yer.duzelt}: ${x.raf}`} data-yer-duzelt={x.yer}>
              {m.yer.duzelt}
            </Button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
