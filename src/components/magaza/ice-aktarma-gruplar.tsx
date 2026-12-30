"use client";

import { useState, type ReactNode } from "react";

import { Badge, type Tone } from "@/components/ui/badge";
import { FilterChip } from "@/components/ui/filters";
import { SATIR_ISARETLERI, type IceGruplar, type IceSayilar, type IsaretliSatir, type SatirDurumu, type SatirIsareti } from "@/lib/perakende/ice-aktarma";
import { iceAktarmaMetinleri, iceSorunMetni, sutunAdi } from "@/lib/perakende/ice-aktarma-metin";
import type { SubeDili } from "@/lib/sube-tipi";

import { Degisiklik } from "./ice-aktarma-degisiklik";

type IslemGrubu = "yeni" | "guncel" | "arsivden";
type Grup = IslemGrubu | SatirIsareti;

const ISLEM = { yeni: "ekle", guncel: "guncelle", arsivden: "arsivden_al" } as const;
const isaretMi = (g: Grup): g is SatirIsareti => (SATIR_ISARETLERI as readonly string[]).includes(g);

/**
 * Önizlemenin satır grupları: dosyanın her satırının nereye gittiği (toplamı dosyanın satır sayısı) ve grup seçimi. Seçim
 * yokken ekranın alışılmış listeleri (`children`: uygulanmayacaklar, uyarılar, değişiklikler), seçiliyken yalnız o grubun ilk
 * satırları. Yeni aktarmada seçim sıfırlanır (üst bileşen `key` verir)
 */
export function IceAktarmaGruplari({
  gruplar,
  sayilar: s,
  dil,
  currency,
  country,
  yerel,
  sayi,
  children,
}: {
  gruplar: IceGruplar;
  sayilar: IceSayilar;
  dil: SubeDili;
  currency: string;
  country: string | null;
  yerel: string;
  sayi: (n: number) => string;
  children: ReactNode;
}) {
  const m = iceAktarmaMetinleri(dil);
  const [grup, setGrup] = useState<Grup | null>(null);
  const adet = (g: Grup) => (isaretMi(g) ? gruplar.isaret[g] : s[g]);
  const ad = (g: Grup) => (isaretMi(g) ? m.isaret[g] : m.sayac[g]);
  const secenekler: Grup[] = ["yeni", "guncel", ...(s.arsivden ? (["arsivden"] as const) : []), ...SATIR_ISARETLERI];
  const isaretliler = grup && isaretMi(grup) ? gruplar.isaretli[grup] : [];
  const degisiklikler = grup && !isaretMi(grup) ? gruplar.degisiklik[ISLEM[grup]] : [];
  const gosterilen = isaretliler.length + degisiklikler.length;

  return (
    <>
      <div className="flex flex-col gap-2">
        <p className="text-sm text-ink-soft [overflow-wrap:anywhere]" data-ice-dagilim="">
          {m.dagilim({
            toplam: sayi(s.satir + gruplar.birlesen),
            yeni: sayi(s.yeni),
            guncel: sayi(s.guncel),
            arsivden: sayi(s.arsivden),
            degismeyen: sayi(s.degismeyen),
            hatali: sayi(s.hatali),
            birlesen: sayi(gruplar.birlesen),
          })}
        </p>
        <h3 id="ice-gruplar" className="text-sm font-semibold text-ink">
          {m.gruplarBaslik}
        </h3>
        <div role="group" aria-labelledby="ice-gruplar" className="flex flex-wrap gap-2" data-ice-gruplar="">
          <FilterChip className="h-11" active={grup === null} onToggle={() => setGrup(null)}>
            {m.grupHepsi}
          </FilterChip>
          {secenekler.map((g) => (
            <span key={g} className="contents" data-ice-grup={g} data-n={adet(g)}>
              <FilterChip className="h-11" active={grup === g} onToggle={() => setGrup(grup === g ? null : g)}>
                {ad(g)} <span className={grup === g ? "tabular text-on-solid/70" : "tabular text-ink-quiet"}>{sayi(adet(g))}</span>
              </FilterChip>
            </span>
          ))}
        </div>
        <p className="text-xs text-ink-mute">{m.isaretKurali}</p>
      </div>

      {grup === null ? (
        children
      ) : (
        <div className="flex flex-col gap-2" data-ice-grup-listesi={grup}>
          <h3 className="text-sm font-semibold text-ink">{ad(grup)}</h3>
          {isaretMi(grup) ? <p className="text-sm text-ink-soft">{m.isaretAciklama[grup]}</p> : null}
          {gosterilen ? (
            <ul className="flex flex-col gap-2">
              {degisiklikler.map((d) => (
                <Degisiklik key={`${d.satir}-${d.urunId ?? "y"}`} d={d} dil={dil} currency={currency} country={country} yerel={yerel} sayi={sayi} />
              ))}
              {isaretliler.map((x) => (
                <Isaretli key={x.satir} x={x} grup={grup} dil={dil} country={country} sayi={sayi} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-mute">{m.grupBos}</p>
          )}
          {adet(grup) > gosterilen ? <p className="text-xs text-ink-mute">{m.ilkler(sayi(gosterilen), sayi(adet(grup)))}</p> : null}
        </div>
      )}
    </>
  );
}

const DURUM_TONU: Record<SatirDurumu, Tone> = { yeni: "green", degisen: "blue", arsivden: "blue", degismeyen: "gray", uygulanmayan: "red" };

/** İşaretli satır: satır no, ad, sonucu, öbür işaretleri, kodları ve nedenleri */
function Isaretli({ x, grup, dil, country, sayi }: { x: IsaretliSatir; grup: Grup; dil: SubeDili; country: string | null; sayi: (n: number) => string }) {
  const m = iceAktarmaMetinleri(dil);
  const kodlar = [x.sku ? `${sutunAdi("sku", dil, country)}: ${x.sku}` : "", x.barkod ? `${sutunAdi("barkod", dil, country)}: ${x.barkod}` : ""].filter(Boolean).join(" · ");
  return (
    <li className="flex flex-col gap-1 rounded-card bg-sunken px-3 py-2 text-sm" data-ice-isaretli={x.satir}>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-xs text-ink-mute">{m.satir(sayi(x.satir))}</span>
        {x.ad ? <span className="font-medium text-ink [overflow-wrap:anywhere]">{x.ad}</span> : null}
        <Badge tone={DURUM_TONU[x.durum]}>{m.satirDurumu[x.durum]}</Badge>
        {x.isaretler
          .filter((i) => i !== grup)
          .map((i) => (
            <Badge key={i} tone="amber">
              {m.isaret[i]}
            </Badge>
          ))}
      </span>
      {kodlar ? <span className="text-xs text-ink-mute [overflow-wrap:anywhere]">{kodlar}</span> : null}
      {x.nedenler.map((n, i) => (
        <span key={i} className="text-ink-soft [overflow-wrap:anywhere]">
          {iceSorunMetni(n, dil, country)}
        </span>
      ))}
    </li>
  );
}
