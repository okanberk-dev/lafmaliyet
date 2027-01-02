"use client";

import { ChevronDown, ImageIcon, RotateCcw, SearchX, Trash2, UtensilsCrossed } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { Button, IconButton } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { matches, SearchField } from "@/components/ui/filters";
import { Select } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/misc";
import { money } from "@/lib/format";
import type { MenuKalemi, MenuSayfasi } from "@/lib/menu/menu-sayfasi";
import { fromMinor } from "@/lib/site-menu/slot";
import { cn } from "@/lib/utils";

import { productHref } from "../urunler/logic";
import { bekleyenMetni, ciftMetni, FiyatPenceresi } from "./fiyat-penceresi";
import { GeriKoyPenceresi, KaldirPenceresi } from "./menuden-kaldir";

const kategoriId = (key: string) => `menu-kategori-${key}`;

/**
 * Kasadaki menünün listesi: kategori kategori, satırda görsel, ad ve fiyat. Fiyata dokununca fiyat penceresi, çöp kutusu
 * menüden kaldırır; menüde olmayanlar en altta, kapalı. Pencereler kalemi kimliğiyle tutar: liste yenilenince güncel fiyat
 */
export function MenuListesi({ veri, sube }: { veri: Pick<MenuSayfasi, "kaynak" | "kategoriler" | "kalemler">; sube: { id: string; ad: string } }) {
  const [ara, setAra] = useState("");
  const [acik, setAcik] = useState<{ tur: "fiyat" | "kaldir" | "geri"; id: number } | null>(null);
  const kategoriAdi = useMemo(() => new Map(veri.kategoriler.map((k) => [k.key, k.ad])), [veri.kategoriler]);
  const uyan = veri.kalemler.filter((k) => matches(`${k.ad} ${kategoriAdi.get(k.kategori) ?? ""}`, ara));
  const gruplar = veri.kategoriler.map((k) => ({ ...k, kalemler: uyan.filter((x) => x.onMenu && x.kategori === k.key) })).filter((g) => g.kalemler.length);
  const olmayan = uyan.filter((k) => !k.onMenu);
  const secili = acik ? (veri.kalemler.find((k) => k.saleItemId === acik.id) ?? null) : null;
  const kapat = () => setAcik(null);

  if (!veri.kalemler.length)
    return <EmptyState icon={<UtensilsCrossed />} title={`${sube.ad} menüsünde ürün yok`} description="“Yeni ürün” ile ekleyin ya da ürün kartından bu şubede satışa açın." />;

  return (
    <div className="space-y-4">
      <div className="no-print sticky top-(--mobile-top-h) z-20 -mx-4 flex gap-2 border-b border-line bg-background/90 px-4 py-2 backdrop-blur-md sm:-mx-6 sm:px-6 lg:-mr-8 lg:-ml-5 lg:pr-8 lg:pl-5">
        <SearchField value={ara} onChange={setAra} placeholder="Ürün ara" className="flex-1" />
        <Select
          aria-label="Kategoriye git"
          className="w-[7.5rem] shrink-0 sm:w-60"
          value=""
          onChange={(e) => document.getElementById(kategoriId(e.target.value))?.scrollIntoView({ block: "start" })}
        >
          <option value="" disabled>
            Kategori
          </option>
          {gruplar.map((g) => (
            <option key={g.key} value={g.key}>
              {g.ad} ({g.kalemler.length})
            </option>
          ))}
        </Select>
      </div>

      {gruplar.map((g) => (
        <Card key={g.key} id={kategoriId(g.key)} className="scroll-mt-32 lg:scroll-mt-20">
          <CardHeader title={g.ad} meta={`${g.kalemler.length} ürün`} className="pb-2 max-sm:px-4" />
          <ul className="divide-y divide-line border-t border-line">
            {g.kalemler.map((k) => (
              <Satir key={k.saleItemId} kalem={k} kasayaGitmez={veri.kaynak === "site" && !k.bagli}>
                <FiyatDugmesi kalem={k} onClick={() => setAcik({ tur: "fiyat", id: k.saleItemId })} />
                <IconButton label={`${k.ad}: menüden kaldır`} tone="danger" onClick={() => setAcik({ tur: "kaldir", id: k.saleItemId })} className="max-sm:absolute max-sm:top-2 max-sm:right-4">
                  <Trash2 size={16} aria-hidden="true" />
                </IconButton>
              </Satir>
            ))}
          </ul>
        </Card>
      ))}

      {!uyan.length ? <EmptyState icon={<SearchX />} title="Bu aramaya uyan ürün yok" /> : null}

      {olmayan.length ? (
        // Arama burada da bulursa bölüm açık gelir
        <Card key={ara ? "arama" : "liste"}>
          <details className="group/olmayan" open={ara !== ""}>
            <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2 px-4 text-sm font-medium text-ink outline-none select-none focus-visible:ring-2 focus-visible:ring-accent/50 sm:px-5 [&::-webkit-details-marker]:hidden">
              <span className="flex-1">Menüde olmayanlar ({olmayan.length})</span>
              <ChevronDown size={18} aria-hidden="true" className="text-ink-mute motion-safe:transition-transform group-open/olmayan:rotate-180" />
            </summary>
            <ul className="divide-y divide-line border-t border-line">
              {olmayan.map((k) => (
                <Satir key={k.saleItemId} kalem={k} soluk>
                  <span className="text-sm tabular text-ink-mute">{ciftMetni(k)}</span>
                  {k.kapali === "arsiv" ? null : (
                    <Button variant="secondary" size="sm" onClick={() => setAcik({ tur: "geri", id: k.saleItemId })} aria-label={`${k.ad}: menüye geri koy`} className="max-sm:absolute max-sm:top-2.5 max-sm:right-4">
                      <RotateCcw size={15} aria-hidden="true" /> Geri koy
                    </Button>
                  )}
                </Satir>
              ))}
            </ul>
          </details>
        </Card>
      ) : null}

      {secili && acik?.tur === "fiyat" ? <FiyatPenceresi key={secili.saleItemId} kalem={secili} sube={sube} onClose={kapat} /> : null}
      {secili && acik?.tur === "kaldir" ? <KaldirPenceresi kalem={secili} sube={sube} kaynak={veri.kaynak} onClose={kapat} /> : null}
      {secili && acik?.tur === "geri" ? <GeriKoyPenceresi kalem={secili} sube={sube} kaynak={veri.kaynak} onClose={kapat} /> : null}
    </div>
  );
}

const KAPALI_NOTU = { "her-sube": "Her şubeden kaldırıldı", "bu-sube": "Bu şubede satılmıyor", arsiv: "Ürün kartı arşivde" } as const;

/** Görsel, ad (ürün kartına bağlantı) ve sağda fiyat ile eylem; telefonda fiyat adın altına iner, eylem sağ üstte */
function Satir({ kalem, soluk, kasayaGitmez, children }: { kalem: MenuKalemi; soluk?: boolean; kasayaGitmez?: boolean; children: React.ReactNode }) {
  const not = kalem.kapali ? KAPALI_NOTU[kalem.kapali] : kasayaGitmez ? "Yalnız panelde: bu kasaya gitmez" : kalem.fiyat?.bekleyen.length ? bekleyenMetni(kalem.fiyat.bekleyen[0]!) : null;
  return (
    <li className="relative flex items-start gap-3 px-4 py-2 sm:items-center sm:px-5">
      <Gorsel url={kalem.gorsel} soluk={soluk} />
      <div className="flex min-w-0 flex-1 flex-col items-start sm:flex-row sm:items-center sm:gap-4">
        <div className={cn("min-w-0 sm:flex-1", soluk ? "max-sm:pr-28" : "max-sm:pr-14")}>
          <Link
            href={productHref(kalem.productId)}
            className="flex min-h-11 items-center rounded-lg text-sm leading-5 font-medium text-ink outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent/50 sm:min-h-9"
          >
            {kalem.ad}
          </Link>
          {not ? <p className="-mt-0.5 pb-1 text-xs leading-4 text-ink-mute">{not}</p> : null}
        </div>
        {children}
      </div>
    </li>
  );
}

function Gorsel({ url, soluk }: { url: string | null; soluk?: boolean }) {
  const [bozuk, setBozuk] = useState<string | null>(null);
  return (
    <span className={cn("mt-0.5 grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-sunken sm:mt-0", soluk && "opacity-60")}>
      {url && bozuk !== url ? (
        // eslint-disable-next-line @next/next/no-img-element -- laffogato.net'teki herkese açık görsel; iyileştirici gerekmez
        <img src={url} alt="" loading="lazy" decoding="async" className="size-full object-cover" onError={() => setBozuk(url)} />
      ) : (
        <ImageIcon size={18} aria-hidden="true" className="text-ink-quiet" />
      )}
    </span>
  );
}

/** Fiyatın kendisi düğme: "M 150 ₺  L 170 ₺", tek boyda yalnız tutar */
function FiyatDugmesi({ kalem, onClick }: { kalem: MenuKalemi; onClick: () => void }) {
  const ikiBoy = kalem.priceMinorL > 0;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${kalem.ad}: ${ciftMetni(kalem)}, fiyatı değiştir`}
      className="inline-flex min-h-11 cursor-pointer items-center gap-3 rounded-full bg-sunken px-3.5 text-sm font-medium tabular text-ink outline-none transition-colors hover:bg-note focus-visible:ring-2 focus-visible:ring-accent/50 sm:min-h-9 pointer-coarse:min-h-11"
    >
      {ikiBoy ? (
        <>
          <Boy ad="M" v={kalem.priceMinor} />
          <Boy ad="L" v={kalem.priceMinorL} />
        </>
      ) : (
        money(fromMinor(kalem.priceMinor))
      )}
    </button>
  );
}

const Boy = ({ ad, v }: { ad: string; v: number }) => (
  <span>
    <span className="mr-1 font-normal text-ink-mute">{ad}</span>
    {money(fromMinor(v))}
  </span>
);
