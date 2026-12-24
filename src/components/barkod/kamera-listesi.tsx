"use client";

import { Archive, Clock, Minus, Plus, TriangleAlert, Undo2 } from "lucide-react";
import { memo, useRef, useState } from "react";

import { barkodMetinleri } from "@/lib/barkod/metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";

import type { KameraSatiri } from "./kamera-okutma";

/*
 * Kamera penceresinin listesi (telefonla okutma; docs/BARKOD.md › Kamerayla okutma › Kamera görünümü): ekranın verdiği
 * satırlar (en yeni önde; sayım ekranının son okutmalarından, okutma-listesi.ts). Etkin satır ilk satırdır, kullanıcı
 * başkasına dokunduysa o; yeni bir ilk satır seçimi sıfırlar. Etkin satırda eksi, adet (dokununca tuş takımı) ve artı, Geri
 * al; diğerleri tek dokunuşla etkin olur. Geri alınan satır üstü çizili ve "Geri alındı" olarak kalır, artı yeniden ekler.
 * İşaretler (bekliyor, bilinmeyen barkod, arşivde) simge ve yazıyla, yalnız renkle değil. Liste durumu tutmaz: adet
 * değişikliği ekrana gider (`onAdet`), ekran olayları yazar, yeni satırlar gelir. Yalnız pencerenin parçasında yüklenir.
 */

export interface KameraListesiProps {
  dil: SubeDili;
  satirlar: readonly KameraSatiri[];
  /** Tuş takımının da sınırı */
  adetEnCok: number;
  /** Adedi değiştir (eksi, artı, Geri al); yoksa satırlar yalnız okunur */
  onAdet?: (anahtar: string, hedef: number) => void;
  /** Adede dokunuldu: pencere tuş takımını açar */
  onTuslar: (satir: KameraSatiri) => void;
}

const dugme =
  "flex touch-manipulation cursor-pointer items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-35";

function Isaret({ satir, dil }: { satir: KameraSatiri; dil: SubeDili }) {
  if (!satir.isaret) return null;
  const m = barkodMetinleri(dil);
  const metin = satir.isaretMetni ?? (satir.isaret === "bilinmeyen" ? m.kameraBilinmeyen : "");
  if (!metin) return null;
  const Simge = satir.isaret === "bekliyor" ? Clock : satir.isaret === "arsiv" ? Archive : TriangleAlert;
  return (
    <span data-isaret={satir.isaret} className={cn("mt-0.5 flex items-center gap-1 text-[12px] leading-4", satir.isaret === "bekliyor" ? "text-white/70" : "text-[#ffb020]")}>
      <Simge size={13} className="shrink-0" aria-hidden="true" />
      {metin}
    </span>
  );
}

function KameraListesiIc({ dil, satirlar, adetEnCok, onAdet, onTuslar }: KameraListesiProps) {
  const m = barkodMetinleri(dil);
  const liste = useRef<HTMLUListElement>(null);
  const yerel = dil === "en" ? "en-GB" : "tr-TR";
  const sayi = (n: number) => n.toLocaleString(yerel);
  /** Kullanıcının dokunduğu satır; o anki ilk satırla birlikte (yeni ilk satır seçimi sıfırlar) */
  const [secim, setSecim] = useState<{ ilk: string; anahtar: string } | null>(null);
  const ilk = satirlar[0]?.anahtar ?? "";
  const etkin = secim && secim.ilk === ilk && satirlar.some((s) => s.anahtar === secim.anahtar) ? secim.anahtar : ilk;

  const sec = (anahtar: string) => {
    setSecim({ ilk, anahtar });
    // Dokunulan satır etkin satır olarak yeniden çizilir: odak onun adedine geçer
    requestAnimationFrame(() => {
      const yeni = liste.current?.querySelector<HTMLElement>(`[data-kamera-satiri="${CSS.escape(anahtar)}"] [data-kamera-adet], [data-kamera-satiri="${CSS.escape(anahtar)}"]`);
      yeni?.focus({ preventScroll: true });
    });
  };

  if (satirlar.length === 0) {
    return <p className="px-4 py-6 text-center text-[13px] text-white/60">{m.kameraListeBos}</p>;
  }

  return (
    <ul ref={liste} aria-label={m.kameraListe} className="flex flex-col">
      {satirlar.map((s) => {
        const geri = s.adet === 0;
        const duzenlenir = s.duzenlenebilir && Boolean(onAdet);
        if (s.anahtar !== etkin) {
          return (
            <li key={s.anahtar} data-kamera-satiri={s.anahtar} data-adet={s.adet} className="border-b border-white/10">
              <button type="button" onClick={() => sec(s.anahtar)} className="flex min-h-12 w-full cursor-pointer items-center gap-3 px-4 py-2 text-left hover:bg-white/5 focus-visible:bg-white/10 focus-visible:outline-none">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={cn("line-clamp-2 text-[14px] leading-5 break-words", geri && "text-white/55 line-through")}>{s.ad}</span>
                  {s.yer ? <span className="text-[12px] leading-4 text-white/70 [overflow-wrap:anywhere]">{s.yer}</span> : null}
                  <Isaret satir={s} dil={dil} />
                </span>
                <span className="shrink-0 text-[14px] text-white/80 tabular-nums">{geri ? m.kameraGeriAlindi : `×${sayi(s.adet)}`}</span>
              </button>
            </li>
          );
        }
        return (
          <li key={s.anahtar} tabIndex={-1} data-kamera-satiri={s.anahtar} data-adet={s.adet} data-etkin="" className="border-b border-white/10 bg-white/[0.07] px-4 py-3 outline-none">
            <p className={cn("line-clamp-2 text-[15px] leading-5 font-semibold break-words", geri && "text-white/55 line-through")}>{s.ad}</p>
            {s.ayrinti ? <p className="truncate text-[13px] leading-5 text-white/70">{s.ayrinti}</p> : null}
            {s.yer ? (
              <p className="text-[13px] leading-5 text-white/85 [overflow-wrap:anywhere]" data-kamera-satir-yeri="">
                {s.yer}
              </p>
            ) : null}
            <Isaret satir={s} dil={dil} />
            <div className="mt-2 flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
              <span className="mr-auto flex flex-col text-[13px] leading-5 text-white/70">
                {s.toplam ? <span>{s.toplam}</span> : null}
                {geri ? <span className="font-medium text-white/90">{m.kameraGeriAlindi}</span> : null}
              </span>
              {duzenlenir ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-kamera-azalt=""
                    onClick={() => onAdet?.(s.anahtar, s.adet - 1)}
                    disabled={s.adet <= 0}
                    aria-label={m.kameraAzalt(s.ad)}
                    className={cn(dugme, "size-12 bg-white/12 text-white hover:bg-white/20")}
                  >
                    <Minus size={22} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-kamera-adet=""
                    onClick={() => onTuslar(s)}
                    aria-label={m.kameraAdetDugmesi(s.ad, s.adet)}
                    className={cn(dugme, "h-12 min-w-16 rounded-2xl px-3 text-[20px] font-semibold tabular-nums ring-1 ring-white/25 hover:bg-white/10")}
                  >
                    {sayi(s.adet)}
                  </button>
                  <button
                    type="button"
                    data-kamera-artir=""
                    onClick={() => onAdet?.(s.anahtar, s.adet + 1)}
                    disabled={s.adet >= adetEnCok}
                    aria-label={m.kameraArtir(s.ad)}
                    className={cn(dugme, "size-12 bg-[#c0f21e] text-black hover:bg-[#c0f21e]/90")}
                  >
                    <Plus size={22} aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <span className="text-[17px] font-semibold tabular-nums">{geri ? null : `×${sayi(s.adet)}`}</span>
              )}
            </div>
            {duzenlenir && !geri ? (
              <div className="mt-2 flex justify-end">
                <button type="button" data-kamera-geri-al="" onClick={() => onAdet?.(s.anahtar, 0)} className={cn(dugme, "h-11 gap-1.5 px-4 text-[14px] font-medium text-white/90 ring-1 ring-white/20 hover:bg-white/10")}>
                  <Undo2 size={16} aria-hidden="true" />
                  {m.kameraGeriAl}
                </button>
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Görünüm (satırlar, geri çağrılar, dil) değişmedikçe yeniden çizilmez: kameranın karesi listeyi çizdirmez */
export const KameraListesi = memo(KameraListesiIc);
